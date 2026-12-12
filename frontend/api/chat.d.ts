type ChatRequest = { method?: string; body?: unknown };
type ChatResponse = {
  statusCode: number;
  headersSent?: boolean;
  setHeader(name: string, value: string): void;
  write(chunk: string): void;
  end(chunk?: string): void;
};
type ChatDependencies = {
  fetch?: typeof fetch;
  env?: Record<string, string | undefined>;
};

export const config: { api: { bodyParser: { sizeLimit: string } } };
export function handleNoorGuideChat(
  req: ChatRequest,
  res: ChatResponse,
  deps?: ChatDependencies,
): Promise<void>;
export default function handler(req: ChatRequest, res: ChatResponse): Promise<void>;
