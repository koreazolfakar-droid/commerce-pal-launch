export function copyVisibleSupportMessageText(
  text: string,
  clipboard?: Pick<Clipboard, "writeText">,
): Promise<boolean>;
