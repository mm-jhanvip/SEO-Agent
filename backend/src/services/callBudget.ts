export class LlmCallBudget {
  private callsMade = 0;

  get calls(): number {
    return this.callsMade;
  }

  async invoke<T>(operation: () => Promise<T>): Promise<T> {
    if (this.callsMade >= 2) throw new Error("The LLM call budget has been exhausted.");
    this.callsMade += 1;
    return operation();
  }
}
