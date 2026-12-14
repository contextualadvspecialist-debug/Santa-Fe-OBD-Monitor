export interface ObdTransport {
  isConnected(): boolean;
  subscribeConnection(listener: (connected: boolean) => void): () => void;
  connect(baudRate: number): Promise<void>;
  disconnect(): Promise<void>;
  write(command: string): Promise<void>;
  readUntilPrompt(prompt?: string, timeoutMs?: number): Promise<string>;
}
