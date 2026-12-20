/**
 * AI model providers known to the Control Center.
 *
 * This is the route-level registry summary: a provider may be listed as
 * configurable while its adapter is not implemented yet. `adapterImplemented`
 * describes whether a provider can actually serve a task; it never means the
 * provider is available right now. Availability is decided per request by the
 * connectivity probe or the model routing capability registry.
 */
export type AiProviderTaskKind = "decision" | "text";

export type AiProviderRegistration = {
  providerKey: string;
  displayName: string;
  adapterImplemented: boolean;
  /** Task kinds the provider may serve. Empty when it is not implemented. */
  supportedTaskKinds: readonly AiProviderTaskKind[];
  /** Capability summary for the admin surface. Never claims availability. */
  capabilityDescription: string;
};

export const subqProviderKey = "subq";
export const subqDecisionModel = "subq-snap-1.3";

export const aiProviderRegistry: readonly AiProviderRegistration[] = [
  {
    providerKey: "google_ai_studio",
    displayName: "Google AI Studio (Gemma)",
    adapterImplemented: true,
    supportedTaskKinds: ["text"],
    capabilityDescription:
      "Free-text and structured text generation through the Gemma adapter.",
  },
  {
    providerKey: subqProviderKey,
    displayName: "SubQ",
    adapterImplemented: true,
    supportedTaskKinds: ["decision"],
    capabilityDescription:
      "Structured decisions only (SubQ Snap). It returns decision output for supported tasks and does not generate free text.",
  },
  {
    providerKey: "openai",
    displayName: "OpenAI",
    adapterImplemented: false,
    supportedTaskKinds: [],
    capabilityDescription:
      "Not implemented in this workspace. It is never reported as available.",
  },
  {
    providerKey: "anthropic",
    displayName: "Anthropic",
    adapterImplemented: false,
    supportedTaskKinds: [],
    capabilityDescription:
      "Not implemented in this workspace. It is never reported as available.",
  },
];

export function findAiProvider(
  providerKey: string,
): AiProviderRegistration | undefined {
  return aiProviderRegistry.find(
    (provider) => provider.providerKey === providerKey,
  );
}

export function providerSupportsTaskKind(
  providerKey: string,
  taskKind: AiProviderTaskKind,
): boolean {
  return (
    findAiProvider(providerKey)?.supportedTaskKinds.includes(taskKind) ?? false
  );
}
