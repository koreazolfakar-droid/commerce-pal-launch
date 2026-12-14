import {
  Check,
  CircleUserRound,
  Crosshair,
  Ellipsis,
  Loader2,
  MapPinned,
  Pencil,
  ReceiptText,
  Search,
  Trash2,
  type LucideIcon,
} from "lucide-react";

import {
  IconTile,
  addressTypeIcon,
  cardClass,
  rowClass,
} from "@/components/customer-account/address-ui";
import { DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { addressDisplayLine, type CustomerAddress } from "@/lib/customerAccount";

export type AddressBookCopy = {
  title: string;
  subtitle: string;
  search: string;
  current: string;
  currentHelp: string;
  add: string;
  elsewhereHelp: string;
  saved: string;
  noSaved: string;
  noSavedHelp: string;
  default: string;
  setDefault: string;
  edit: string;
  delete: string;
  myOrders: string;
  profile: string;
};

export function AddressBookView({
  copy,
  ar,
  direction,
  NextIcon,
  search,
  setSearch,
  startDraft,
  pending,
  loading,
  addresses,
  selectedAddressId,
  error,
  onOpenOrders,
  onOpenProfile,
  onSelect,
  onEdit,
  onMakeDefault,
  onDelete,
}: {
  copy: AddressBookCopy;
  ar: boolean;
  direction: "ltr" | "rtl";
  NextIcon: LucideIcon;
  search: string;
  setSearch: (value: string) => void;
  startDraft: (useCurrentLocation: boolean, initialQuery?: string) => void | Promise<void>;
  pending: string;
  loading: boolean;
  addresses: CustomerAddress[];
  selectedAddressId: string | null;
  error: string;
  onOpenOrders: () => void;
  onOpenProfile: () => void;
  onSelect: (address: CustomerAddress) => void;
  onEdit: (address: CustomerAddress) => void | Promise<void>;
  onMakeDefault: (address: CustomerAddress) => void | Promise<void>;
  onDelete: (address: CustomerAddress) => void;
}) {
  return (
    <div className="max-h-[92dvh] overflow-y-auto p-5 pt-4 sm:p-7">
      <DialogHeader className="text-start">
        <div className="flex items-start justify-between gap-3">
          <div>
            <DialogTitle className="text-xl font-extrabold tracking-[-0.02em] sm:text-2xl">
              {copy.title}
            </DialogTitle>
            <DialogDescription className="mt-1 text-[13px] leading-5 text-muted-foreground">
              {copy.subtitle}
            </DialogDescription>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onOpenOrders()}
              className="grid h-11 w-11 place-items-center rounded-xl border border-border bg-card transition-colors hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              aria-label={copy.myOrders}
              title={copy.myOrders}
            >
              <ReceiptText className="h-5 w-5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => onOpenProfile()}
              className="grid h-11 w-11 place-items-center rounded-xl border border-border bg-card transition-colors hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              aria-label={copy.profile}
              title={copy.profile}
            >
              <CircleUserRound className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>
        </div>
      </DialogHeader>

      <form
        className="mt-5 flex h-12 items-center gap-3 rounded-xl border border-border bg-card px-3.5 transition-colors focus-within:border-primary/50 focus-within:ring-2 focus-within:ring-ring/30"
        onSubmit={(event) => {
          event.preventDefault();
          if (search.trim()) void startDraft(false, search);
        }}
      >
        <Search className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
        <input
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder={copy.search}
          className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
        />
        {search.trim() ? (
          <button
            type="submit"
            className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary transition hover:bg-primary/15"
            aria-label={ar ? "البحث على الخريطة" : "Search on map"}
          >
            <NextIcon className="h-4 w-4" aria-hidden="true" />
          </button>
        ) : null}
      </form>

      <div className="mt-4 divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
        <button
          type="button"
          onClick={() => void startDraft(true)}
          className="flex min-h-[4.25rem] w-full items-center gap-3 px-4 py-3 text-start transition-colors hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:opacity-70"
          disabled={pending === "draft"}
        >
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
            <Crosshair className="h-5 w-5" aria-hidden="true" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-bold">{copy.current}</span>
            <span className="mt-0.5 block text-xs text-muted-foreground">{copy.currentHelp}</span>
          </span>
          {pending === "draft" ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <NextIcon className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
          )}
        </button>
        <button
          type="button"
          onClick={() => void startDraft(false)}
          className="flex min-h-[4.25rem] w-full items-center gap-3 px-4 py-3 text-start transition-colors hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        >
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-surface text-foreground">
            <MapPinned className="h-5 w-5" aria-hidden="true" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-bold">{copy.add}</span>
            <span className="mt-0.5 block text-xs text-muted-foreground">{copy.elsewhereHelp}</span>
          </span>
          <NextIcon className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
        </button>
      </div>

      <h3 className="mt-7 text-base font-extrabold tracking-[-0.01em]">{copy.saved}</h3>
      <div className="mt-3 space-y-3">
        {loading ? (
          <div className="grid place-items-center py-10">
            <Loader2 className="h-6 w-6 animate-spin text-primary" aria-hidden="true" />
          </div>
        ) : addresses.length ? (
          addresses.map((address) => {
            const Icon = addressTypeIcon(address.addressType);
            const selected = selectedAddressId === address.id;
            return (
              <div
                key={address.id}
                className={
                  "flex items-center gap-3 rounded-xl border bg-card p-3.5 transition-colors " +
                  (selected ? "border-primary ring-1 ring-primary/20" : "border-border")
                }
              >
                <button
                  type="button"
                  onClick={() => {
                    onSelect(address);
                  }}
                  className="flex min-w-0 flex-1 items-center gap-3 text-start"
                >
                  <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
                    <Icon className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2">
                      <span className="truncate text-sm font-extrabold">
                        {address.nickname || copy.saved}
                      </span>
                      {address.isDefault ? (
                        <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-bold text-primary">
                          {copy.default}
                        </span>
                      ) : null}
                    </span>
                    <span className="mt-1 line-clamp-2 text-xs leading-5 text-muted-foreground">
                      {addressDisplayLine(address)}
                    </span>
                  </span>
                </button>

                <DropdownMenu dir={direction}>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      aria-label={ar ? "خيارات العنوان" : "Address options"}
                      className="grid h-11 w-11 shrink-0 place-items-center rounded-lg transition-colors hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <Ellipsis className="h-5 w-5" aria-hidden="true" />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-52 rounded-xl p-1.5">
                    <DropdownMenuItem onSelect={() => void onEdit(address)} className="rounded-lg">
                      {pending === "edit:" + address.id ? (
                        <Loader2 className="me-2 h-4 w-4 animate-spin" aria-hidden="true" />
                      ) : (
                        <Pencil className="me-2 h-4 w-4" aria-hidden="true" />
                      )}
                      {copy.edit}
                    </DropdownMenuItem>
                    {!address.isDefault ? (
                      <DropdownMenuItem
                        onSelect={() => void onMakeDefault(address)}
                        className="rounded-lg"
                      >
                        <Check className="me-2 h-4 w-4" aria-hidden="true" />
                        {copy.setDefault}
                      </DropdownMenuItem>
                    ) : null}
                    <DropdownMenuItem
                      onSelect={() => onDelete(address)}
                      className="rounded-lg text-destructive focus:text-destructive"
                    >
                      <Trash2 className="me-2 h-4 w-4" aria-hidden="true" />
                      {copy.delete}
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            );
          })
        ) : (
          <div className="flex flex-col items-center gap-2 rounded-xl border border-border bg-surface/60 px-6 py-7 text-center">
            <MapPinned className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
            <p className="text-sm font-semibold">{copy.noSaved}</p>
            <p className="text-xs leading-5 text-muted-foreground">{copy.noSavedHelp}</p>
          </div>
        )}
      </div>

      {error ? (
        <p
          role="status"
          className="mt-4 rounded-xl bg-destructive/10 px-3 py-2 text-sm text-destructive"
        >
          {error}
        </p>
      ) : null}
    </div>
  );
}
