import { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState, type PropsWithChildren } from "react";
import { AlertCircle } from "lucide-react";

interface ErrorEntry {
  id: string;
  message: string;
}

interface ErrorDialogContextValue {
  registerError: (id: string, message: string) => () => void;
  dismissError: (id: string) => void;
  showError: (message: string) => void;
}

const ErrorDialogContext = createContext<ErrorDialogContextValue | null>(null);

export function ErrorDialogProvider({ children }: PropsWithChildren) {
  const [errors, setErrors] = useState<ErrorEntry[]>([]);
  const nextId = useRef(0);
  const registerError = useCallback((id: string, message: string) => {
    setErrors((current) => [...current.filter((error) => error.id !== id), { id, message }]);
    return () => setErrors((current) => current.filter((error) => error.id !== id));
  }, []);
  const dismissError = useCallback((id: string) => {
    setErrors((current) => current.filter((error) => error.id !== id));
  }, []);
  const showError = useCallback((message: string) => {
    const id = `error-${++nextId.current}`;
    setErrors((current) => [...current, { id, message }]);
  }, []);
  const contextValue = useMemo(() => ({ registerError, dismissError, showError }), [registerError, dismissError, showError]);
  const activeError = errors[0];

  return (
    <ErrorDialogContext.Provider value={contextValue}>
      {children}
      {activeError && (
        <AlertDialog
          key={activeError.id}
          message={activeError.message}
          onDismiss={() => dismissError(activeError.id)}
        />
      )}
    </ErrorDialogContext.Provider>
  );
}

export function ErrorDialog({ message }: { message: string }) {
  const context = useContext(ErrorDialogContext);
  const id = useId();

  useEffect(() => {
    if (!context) throw new Error("ErrorDialog must be rendered inside ErrorDialogProvider.");
    return context.registerError(id, message);
  }, [context, id, message]);

  return null;
}

export function useErrorDialog() {
  const context = useContext(ErrorDialogContext);
  if (!context) throw new Error("useErrorDialog must be used within ErrorDialogProvider.");
  return context;
}

function AlertDialog({ message, onDismiss }: { message: string; onDismiss: () => void }) {
  const dismissButton = useRef<HTMLButtonElement>(null);
  const previouslyFocused = useRef<HTMLElement | null>(null);

  useEffect(() => {
    previouslyFocused.current = document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;
    dismissButton.current?.focus();
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        onDismiss();
        return;
      }
      if (event.key === "Tab") {
        const buttons = document.querySelectorAll<HTMLButtonElement>(".error-dialog button");
        const firstButton = buttons[0];
        const lastButton = buttons[buttons.length - 1];
        if (event.shiftKey && document.activeElement === firstButton) {
          event.preventDefault();
          lastButton?.focus();
        } else if (!event.shiftKey && document.activeElement === lastButton) {
          event.preventDefault();
          firstButton?.focus();
        }
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      previouslyFocused.current?.focus();
    };
  }, []);

  return (
    <div
      className="error-dialog-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onDismiss();
      }}
    >
      <section
        className="panel error-dialog"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="error-dialog-title"
        aria-describedby="error-dialog-message"
      >
        <div className="error-dialog-heading">
          <span className="error-dialog-icon"><AlertCircle size={20} aria-hidden="true" /></span>
          <h2 id="error-dialog-title">Something went wrong</h2>
        </div>
        <p id="error-dialog-message">{message}</p>
        <button ref={dismissButton} className="button button-primary" type="button" onClick={onDismiss}>
          Dismiss
        </button>
      </section>
    </div>
  );
}
