/** Messages exchanged over the WebSocket demo (wss://echo.websocket.org echoes them back). */
export interface ChatMessage {
  kind: 'chat';
  user: string;
  text: string;
  sentAt: number;
}
