/**
 * tools/library-error.mjs — shared error type for the local file stores.
 *
 * The class is separate from `library-store.mjs` so package helpers can throw
 * the same error without creating an import cycle.
 */

export class LibraryError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.name = 'LibraryError';
    this.status = status;
  }
}
