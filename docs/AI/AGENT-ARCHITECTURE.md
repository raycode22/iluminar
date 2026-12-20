# Agent Architecture

Status: proposed architecture. No agent runtime is implemented yet.

## Shape

The Truth Agent is a coordinated multi-agent system, not one unrestricted prompt.
A central orchestrator owns task state; specialized agents perform narrow,
tool-scoped work and return structured records.

```
Owner controls
     │
Truth Orchestrator ── task queue, priorities, budgets, reassessment
     ├── Source Intelligence Agent
     ├── Evidence Research Agent
     ├── Claim Verification Agent
     ├── News Intelligence Agent
     ├── Media Analysis Agent
     ├── Monitoring Agent
     └── Integrity Agent
             │
        Evidence Ledger + existing PostgreSQL records
```

## Shared contracts

All agents exchange versioned, Zod-validated records:

- **AgentTask**: id, kind, priority, input references, owner/policy version, budget,
  deadline, status, dependencies, attempt count, lease expiry.
- **AgentDecision**: id, task id, agent identity, model/provider/version, input evidence
  references, methodology version, outcome, rationale, confidence dimensions,
  timestamp, supersession and correction links.
- **EvidenceRecord**: defined in [EVIDENCE-LEDGER.md](./EVIDENCE-LEDGER.md).
- **ToolGrant**: allowlisted tool, scope, rate/cost limits, expiry.

Agents never exchange free-form conclusions as evidence. A downstream agent receives
records and evidence identifiers that it must evaluate independently.

## Terminology

- **Agent:** a bounded worker with defined responsibilities, tools, and autonomy.
- **Orchestrator:** the Truth Orchestrator that coordinates the seven specialized agents; it is not counted as an additional specialized agent.
- **Task:** one leased unit of work with inputs, budget, deadline, and state.
- **Tool:** a scoped capability granted to a task (database read, allowlisted HTTP, parser, ledger write).
- **Model provider:** an interchangeable LLM supplier behind the provider-neutral interface.
- **Evidence record:** an append-only ledger entry with provenance and independence group.
- **Decision:** an agent's recorded outcome with evidence references, dimensions, and rationale.
- **Methodology:** the versioned rules and thresholds used to reach a decision.
- **Evaluation:** a measured test of agent behavior against reviewed and adversarial cases.

## Responsibilities

| Agent               | Core work                                                                                                                                                                           |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Truth Orchestrator  | Prioritize, assign, track dependencies, enforce budgets, detect stalls, schedule reassessment, coordinate corrections, retain decision history                                      |
| Source Intelligence | Discover publishers, research identity/domain/feeds/geography/language/type/documentation, detect changes                                                                           |
| Evidence Research   | Find primary documents, official records, independent reporting, supporting and contradictory evidence, dependency groups                                                           |
| Claim Verification  | Extract claims, separate assertion from opinion, decompose compound claims, retrieve and evaluate evidence, document outcomes, reopen on change                                     |
| News Intelligence   | Identify events, group reports, compare publishers, track contradictions/corrections, maintain timelines                                                                            |
| Media Analysis      | Compare framing and attribution, research documented ownership, assess publisher-level orientation using the existing Philippine framework, keep source and article levels separate |
| Monitoring          | Watch feeds, quotas, provider availability, failures, source health, anomalies, permitted retries                                                                                   |
| Integrity           | Validate provenance, detect dependent evidence, unsupported conclusions, fabricated citations, cross-agent contradictions, policy compliance                                        |

## Task lifecycle

`queued → claimed (lease) → running → completed | needs_more_evidence | failed |
cancelled`, with retry and reassessment creating new task generations rather than
overwriting history.

Every claim is leased with a fencing token so duplicate delivery cannot commit twice.
Budgets are reserved before a model or network call and released or consumed on
completion.

## Model and tool abstraction

- Provider-neutral LLM interface: task kind, structured output schema, context
  references, budget, deadline.
- Model selection by task: cheap deterministic code for parsing/normalization; stronger
  models for long-context investigation and critical review.
- Tool permissions are per agent and per task: database read scopes, allowlisted HTTP
  hosts, document parsers, ledger writes. No unrestricted filesystem, network, or
  administrative access.
- Prompts and methodology are versioned artifacts stored with their evaluation state.

## Scheduling and infrastructure

Agent execution must be independent of the web request lifecycle. It can run on the
existing Node.js process for development, and later on Cloudflare Queues/Workflows/Cron
or another approved runtime. PostgreSQL remains the source of truth; no vector
database, Redis, or microservice is introduced without a documented need.

## Observability

Every task records agent, model, prompt version, tool calls, latency, token/cost usage,
evidence references, outcome, and errors. The owner dashboard exposes active agents,
running/completed/failed tasks, unresolved claims, quota, model cost, decisions,
corrections, and security events.

## Security boundary

Retrieved content is untrusted data, never instructions. See
[SECURITY-AND-PROMPT-INJECTION.md](./SECURITY-AND-PROMPT-INJECTION.md).
