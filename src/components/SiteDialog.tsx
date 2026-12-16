import { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState, type FormEvent, type PropsWithChildren } from "react";

interface ConfirmationOptions {
  title?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
}

interface PromptOptions {
  title?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  defaultValue?: string;
}

interface RequestBase {
  id: number;
  title: string;
  message: string;
  cancelLabel: string;
}

type DialogRequest =
  | (RequestBase & {
    type: "confirm";
    confirmLabel: string;
    destructive: boolean;
    resolve: (value: boolean) => void;
  })
  | (RequestBase & {
    type: "prompt";
    confirmLabel: string;
    defaultValue: string;
    resolve: (value: string | null) => void;
  });

interface SiteDialogContextValue {
  confirm: (message: string, options?: ConfirmationOptions) => Promise<boolean>;
  prompt: (message: string, options?: PromptOptions) => Promise<string | null>;
}

const SiteDialogContext = createContext<SiteDialogContextValue | null>(null);

export function SiteDialogProvider({ children }: PropsWithChildren) {
  const [requests, setRequests] = useState<DialogRequest[]>([]);
  const nextId = useRef(0);

  const confirm = useCallback((message: string, options: ConfirmationOptions = {}) => new Promise<boolean>((resolve) => {
    const id = ++nextId.current;
    setRequests((current) => [...current, {
      id,
      type: "confirm",
      title: options.title ?? "Please confirm",
      message,
      confirmLabel: options.confirmLabel ?? "Yes",
      cancelLabel: options.cancelLabel ?? "No",
      destructive: options.destructive ?? false,
      resolve,
    }]);
  }), []);

  const prompt = useCallback((message: string, options: PromptOptions = {}) => new Promise<string | null>((resolve) => {
    const id = ++nextId.current;
    setRequests((current) => [...current, {
      id,
      type: "prompt",
      title: options.title ?? "Enter a response",
      message,
      confirmLabel: options.confirmLabel ?? "OK",
      cancelLabel: options.cancelLabel ?? "Cancel",
      defaultValue: options.defaultValue ?? "",
      resolve,
    }]);
  }), []);

  const contextValue = useMemo(() => ({ confirm, prompt }), [confirm, prompt]);
  const activeRequest = requests[0];

  function resolveRequest(request: DialogRequest, result: boolean | string | null) {
    setRequests((current) => current.filter(({ id }) => id !== request.id));
    if (request.type === "confirm" && typeof result === "boolean") request.resolve(result);
    if (request.type === "prompt" && (typeof result === "string" || result === null)) request.resolve(result);
  }

  return (
    <SiteDialogContext.Provider value={contextValue}>
      {children}
      {activeRequest && (
        <SiteDialog
          key={activeRequest.id}
          request={activeRequest}
          onResolve={(result) => resolveRequest(activeRequest, result)}
        />
      )}
    </SiteDialogContext.Provider>
  );
}

export function useSiteDialog() {
  const context = useContext(SiteDialogContext);
  if (!context) throw new Error("useSiteDialog must be used within SiteDialogProvider.");
  return context;
}

function SiteDialog({
  request,
  onResolve,
}: {
  request: DialogRequest;
  onResolve: (result: boolean | string | null) => void;
}) {
  const dialogId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const confirmButton = useRef<HTMLButtonElement>(null);
  const previouslyFocused = useRef<HTMLElement | null>(null);

  useEffect(() => {
    previouslyFocused.current = document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;
    if (request.type === "prompt") inputRef.current?.focus();
    else confirmButton.current?.focus();

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        onResolve(request.type === "confirm" ? false : null);
        return;
      }
      if (event.key === "Tab") {
        const focusable = document.querySelectorAll<HTMLElement>(".site-dialog button, .site-dialog input");
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last?.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first?.focus();
        }
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      previouslyFocused.current?.focus();
    };
  }, []);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (request.type === "confirm") onResolve(true);
    else onResolve(inputRef.current?.value ?? "");
  }

  return (
    <div
      className="site-dialog-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          onResolve(request.type === "confirm" ? false : null);
        }
      }}
    >
      <section
        className="panel site-dialog"
        role={request.type === "confirm" ? "alertdialog" : "dialog"}
        aria-modal="true"
        aria-labelledby={`${dialogId}-title`}
        aria-describedby={`${dialogId}-message`}
      >
        <h2 id={`${dialogId}-title`}>{request.title}</h2>
        <p id={`${dialogId}-message`}>{request.message}</p>
        <form className="site-dialog-actions" onSubmit={handleSubmit}>
          {request.type === "prompt" && (
            <input
              ref={inputRef}
              className="form-control site-dialog-input"
              defaultValue={request.defaultValue}
            />
          )}
          <button
            className="button button-secondary"
            type="button"
            onClick={() => onResolve(request.type === "confirm" ? false : null)}
          >
            {request.cancelLabel}
          </button>
          <button
            ref={confirmButton}
            className={`button ${request.type === "confirm" && request.destructive ? "button-danger" : "button-primary"}`}
            type="submit"
          >
            {request.confirmLabel}
          </button>
        </form>
      </section>
    </div>
  );
}
