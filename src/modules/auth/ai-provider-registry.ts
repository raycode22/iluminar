/**
 * AI model providers known to the Control Center.
 *
 * This is the route-level registry summary: a provider may be listed as
 * configurable while its adapter is not implemented yet. The only AI adapter
 * implemented in this workspace is Google AI Studio (Gemma).
 */
export type AiProviderRegistration = {
  providerKey: string;
  displayName: string;
  adapterImplemented: boolean;
};

export const aiProviderRegistry: readonly AiProviderRegistration[] = [
  {
    providerKey: "google_ai_studio",
    displayName: "Google AI Studio (Gemma)",
    adapterImplemented: true,
  },
];

export function findAiProvider(
  providerKey: string,
): AiProviderRegistration | undefined {
  return aiProviderRegistry.find(
    (provider) => provider.providerKey === providerKey,
  );
}
