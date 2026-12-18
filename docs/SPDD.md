# Structured Prompt-Driven Development (SPDD)

SPDD is a disciplined workflow for using coding assistants without surrendering engineering control.

1. State the task, scope, and acceptance criteria.
2. Identify authoritative requirements and relevant files.
3. Ask the agent to inspect before changing files.
4. Review the proposed plan for scope and risks.
5. Implement in small increments.
6. Run tests, typecheck, lint, and build as applicable.
7. Review the full diff, security, accessibility, and data implications.
8. Update documentation and ADRs where needed.
9. Human maintainer approves and publishes.

Do not use prompts as a substitute for requirements, code review, tests, or human approval.
