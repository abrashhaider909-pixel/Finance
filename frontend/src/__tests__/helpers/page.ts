import { within } from "@testing-library/react";

/**
 * Queries on the current page. Use this instead of Testing Library's `screen`, which is
 * bound to the document of the first test file a worker runs (workers reuse modules
 * across files, but each file gets a fresh jsdom document).
 */
export const page = () => within(document.body);
