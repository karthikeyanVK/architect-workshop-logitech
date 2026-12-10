# Enterprise Sales Opportunity Assessment

version: 1.0
description: Research a prospective customer and identify potential sales opportunities.
input: company_name, website, industry

## company_research
objective: Research the target company. Use the knowledge base for any existing intelligence (meeting notes, lead intake notes, market trends). Say so when nothing is found; never invent facts.
tools: search_knowledge_base
output: company_profile, industry, business_model, key_challenges

## sales_intelligence
objective: Retrieve existing sales intelligence for the company: whether it is already a customer, deal and revenue history, and open opportunities.
tools: lookup_customer, lookup_deal, pipeline_report
output: existing_customers, sales_history, existing_opportunities

## opportunity_analysis
objective: Combine the company research and existing sales intelligence. Identify the main opportunity areas and give an opportunity_score from 1 to 10 with a one-line reason.
depends_on: company_research, sales_intelligence
output: opportunity_areas, opportunity_score

## solution_mapping
objective: Map the identified opportunity areas to our offerings. Cite product docs and pricing from the knowledge base as supporting evidence.
tools: search_knowledge_base
depends_on: opportunity_analysis
output: recommended_products, solution_fit, supporting_evidence

## sales_strategy
objective: Prepare the sales engagement strategy: how to approach the account, who to involve, and the next concrete actions.
depends_on: solution_mapping
output: engagement_strategy, next_actions, sales_assessment

## final_output
format: structured_report
sections: company_profile, opportunity_analysis, recommended_solutions, sales_strategy, next_actions

