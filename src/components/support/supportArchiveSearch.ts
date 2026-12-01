import type { SupportHistoryCursor, SupportMessage, SupportThreadPage } from "@/lib/supportChat";

export type ArchiveStart = {offset:number;cursor:SupportHistoryCursor|null};
export type ArchiveResult = {messages:SupportMessage[];next:ArchiveStart|null};
export const firstArchiveStart:ArchiveStart={offset:0,cursor:null};

export async function searchSupportArchive(
  customerId: string,
  archiveStart: ArchiveStart,
  archiveSearchTerm: string,
  signal: AbortSignal,
  loadSupportThread: (customerId: string, page: number, cursor: SupportHistoryCursor | null, signal: AbortSignal) => Promise<SupportThreadPage>,
): Promise<ArchiveResult> {
  const found: SupportMessage[] = [];
  let next:ArchiveStart|null=null;
  let before=archiveStart.cursor;
  // Each explicit batch reads at most ten pages, then offers the next cursor.
  for (let index = 0; index < 10; index++) {
    if (signal.aborted) throw new Error("Search canceled");
    const result = await loadSupportThread(customerId, archiveStart.offset+index, before, signal);
    const batch = result.messages;
    const needle = archiveSearchTerm.toLocaleLowerCase();
    found.unshift(...batch.filter(message => [message.body, message.product_context?.title, message.product_context?.title_ar].join(" ").toLocaleLowerCase().includes(needle)));
    if (!result.has_older || !batch.length) break;
    before=result.structured?{direction:"older",id:batch[0].id}:null;
    if(index===9) next={offset:archiveStart.offset+index+1,cursor:before};
  }
  return {messages: [...new Map(found.map(message => [message.id,message])).values()], next};
}
