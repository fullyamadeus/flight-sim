/** Which page of a menu is open, and the way back. No DOM. */
export class PageStack<Id extends string> {
  private readonly pages: Id[] = [];

  get current(): Id | null {
    return this.pages[this.pages.length - 1] ?? null;
  }

  get depth(): number {
    return this.pages.length;
  }

  /** Starts again from these pages; the last one is open. */
  reset(...pages: Id[]): void {
    this.pages.splice(0, this.pages.length, ...pages);
  }

  push(id: Id): void {
    if (this.current !== id) this.pages.push(id);
  }

  /** One step back. False on the first page: then the menu decides what leaving it means. */
  back(): boolean {
    if (this.pages.length < 2) return false;
    this.pages.pop();
    return true;
  }
}
