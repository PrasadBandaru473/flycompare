// Open external links in the in-app browser on device, falling back to a new
// tab in the web/dev environment.
import { Browser } from '@capacitor/browser'
import { Capacitor } from '@capacitor/core'

export async function openExternal(url: string): Promise<void> {
  if (!url) return
  try {
    if (Capacitor.isNativePlatform()) {
      await Browser.open({ url })
    } else {
      window.open(url, '_blank', 'noopener')
    }
  } catch {
    window.open(url, '_blank', 'noopener')
  }
}
