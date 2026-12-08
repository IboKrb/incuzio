// Typen für Pakete, die keine mitbringen.
declare module 'linebreak' {
  /** Umbruchstellen nach den Unicode-Regeln (UAX #14). */
  export class LineBreaker {
    constructor(text: string);
    nextBreak(): { position: number; required: boolean } | null;
  }
}
