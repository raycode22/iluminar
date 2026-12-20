# Security and Prompt-Injection Architecture

Status: proposed. Existing application controls remain in force.

## Threat

Articles, HTML, PDFs, feeds, API responses, social posts, and user submissions are
untrusted data. They may contain instructions that attempt to override policy, exfiltrate
secrets, or trigger dangerous tools.

## Required controls

- **Instruction/data separation:** retrieved content is always delimited and labeled as
  data. It never enters the system-instruction channel.
- **Tool allowlists:** each agent receives only the tools its task requires, with scoped
  database reads, allowlisted hosts, and explicit write targets.
- **Least privilege:** no research agent receives unrestricted filesystem, network,
  database, or administrative access.
- **Credential isolation:** API keys and session secrets are never placed in prompts,
  evidence records, logs, or model outputs.
- **SSRF protection:** reuse the existing URL/redirect/IP validation for every outbound
  request; agent tools may not bypass it.
- **Document restrictions:** parse bounded, supported formats; never execute macros,
  scripts, or embedded instructions; cap size and pages.
- **Output validation:** every model output is schema-validated and policy-checked
  before a tool call or ledger write.
- **Sandboxed execution:** any code or command execution runs in an isolated, bounded
  environment with no secrets.
- **Action auditing:** every tool call and decision is logged with actor, task, inputs
  by reference, and outcome.
- **Cost and rate limits:** per-task, per-agent, and per-day budgets; no unbounded
  loops or retries.
- **Retention and redaction:** minimal data, redacted secrets, documented retention.

## Non-permitted actions

Agents may not bypass access controls, quotas, or publisher restrictions; delete audit
or evidence history; alter collected originals; expose credentials; publish private
personal information; make unsupported accusations; spend unbounded budget; change
external accounts; or contact anyone without explicit owner authorization.

## Evaluation

Prompt-injection tests, secret-exfiltration tests, tool-misuse tests, and dependency/
evidence-integrity tests are required before an agent is enabled.
