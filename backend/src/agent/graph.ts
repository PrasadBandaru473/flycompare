import { StateGraph, Send } from '@langchain/langgraph'
import { AgentState, type AgentStateType } from './state'
import { extractParams } from './nodes/extractParams'
import { scrapeCompetitor } from './nodes/scrapeCompetitors'
import { rank } from './nodes/rank'
import { COMPETITORS } from '../competitors/registry'

export function buildGraph() {
  const graph = new StateGraph(AgentState)
    .addNode('extract', extractParams)
    .addNode('scrape', scrapeCompetitor) // fan-out, normalizes to AED itself
    .addNode('rank', rank) // injects Cleartrip baseline + sorts
    .addEdge('__start__', 'extract')
    // Fan out to one scrape branch per enabled competitor, in parallel.
    .addConditionalEdges(
      'extract',
      (state: AgentStateType) =>
        COMPETITORS.filter((c) => c.enabled).map(
          (c) => new Send('scrape', { ...state, currentCompetitor: c }),
        ),
      ['scrape'],
    )
    // All scrape branches fan in (reducer merges), then rank.
    .addEdge('scrape', 'rank')
    .addEdge('rank', '__end__')

  return graph.compile()
}

// Singleton compiled graph for the process.
let _graph: ReturnType<typeof buildGraph> | null = null
export function getGraph() {
  if (!_graph) _graph = buildGraph()
  return _graph
}
