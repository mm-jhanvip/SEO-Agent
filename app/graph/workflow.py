"""Compiled SEO-agent graph."""

from langgraph.graph import END, START, StateGraph

from app.graph.nodes import analyze_node, enhance_node, ingest_node, research_node
from app.graph.state import SEOState

builder = StateGraph(SEOState)
builder.add_node("ingest", ingest_node)
builder.add_node("research", research_node)
builder.add_node("analyze", analyze_node)
builder.add_node("enhance", enhance_node)
builder.add_edge(START, "ingest")
builder.add_edge("ingest", "research")
builder.add_edge("research", "analyze")
builder.add_edge("analyze", "enhance")
builder.add_edge("enhance", END)

seo_workflow = builder.compile()
