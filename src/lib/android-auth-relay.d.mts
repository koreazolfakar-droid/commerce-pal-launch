export function androidAuthRelay(request: Request): Response | null;

declare const worker: { fetch(request: Request): Response | Promise<Response> };
export default worker;
