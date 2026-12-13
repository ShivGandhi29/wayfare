/** Thrown by NullProvider, and by any real provider once its key stops verifying. */
export class AiUnavailableError extends Error {
  constructor() {
    super('No AI provider is set up. Add a key in Settings.')
    this.name = 'AiUnavailableError'
  }
}

/** Thrown by a real provider's capability methods until Phase 6 implements them. */
export class AiNotImplementedError extends Error {
  constructor(capability: string) {
    super(`${capability} isn't built yet.`)
    this.name = 'AiNotImplementedError'
  }
}
