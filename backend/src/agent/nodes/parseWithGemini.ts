import { GoogleGenAI, Type } from '@google/genai'
import type { Competitor, SearchParams } from '../../competitors/registry'

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY ?? '' })

interface ParsedFlight {
  price: number
  airline: string
  stops: number
  duration: string
}

// Prefer embedded structured data over rendered text where available.
function extractRelevantContent(dom: string): string {
  // 1) Surface embedded JSON blobs (__NEXT_DATA__, ld+json, price arrays) that
  //    usually contain fares even when below the fold / lazy-loaded.
  // 2) Fall back to readable text. Cap at ~16k chars (not 8k) to avoid cutting fares.
  const json = dom.match(/__NEXT_DATA__"[^>]*>(.+?)<\/script>/s)?.[1]
  const base = json ? `EMBEDDED_JSON:\n${json}\n\nTEXT:\n${dom}` : dom
  return base.slice(0, 16000)
}

function stripFences(t: string) {
  return t.trim().replace(/^```(?:json)?/i, '').replace(/```$/, '').trim()
}

export async function parseWithGemini(
  domSnapshot: string,
  params: SearchParams,
  competitor: Competitor,
): Promise<ParsedFlight | null> {
  const content = extractRelevantContent(domSnapshot)
  const prompt = `You are a flight price extraction assistant.
This is content from a ${competitor.name} flight search results page.
Search: ${params.origin} → ${params.destination} on ${params.departureDate}, ${params.adults} adult(s), ${params.cabinClass}.
Return the CHEAPEST available flight. price is a number in ${competitor.currency} with no symbols.
If the page is blocked / loading / CAPTCHA / has no results, return null values (price <= 0).
CONTENT:
${content}`

  try {
    const res = await ai.models.generateContent({
      model: 'gemini-2.0-flash',
      contents: prompt,
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            price: { type: Type.NUMBER },
            airline: { type: Type.STRING },
            stops: { type: Type.INTEGER },
            duration: { type: Type.STRING },
          },
          required: ['price', 'airline', 'stops', 'duration'],
        },
      },
    })
    const parsed = JSON.parse(stripFences(res.text ?? '')) as ParsedFlight
    if (!parsed || !(parsed.price > 0)) return null // treat 0/negative as "no fare found"
    return parsed
  } catch {
    return null
  }
}
