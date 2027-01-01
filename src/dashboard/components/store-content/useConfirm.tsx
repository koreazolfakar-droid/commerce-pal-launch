import DashboardConfirmDialog from "@/dashboard/components/DashboardConfirmDialog";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";

type Question = {
  title: string;
  description: string;
  confirmLabel: string;
  destructive?: boolean;
};

/**
 * Asks in the dashboard's own dialog and waits for the answer, so a page keeps
 * the order it had with the browser's question: ask, then act.
 */
export function useConfirm(): [(question: Question) => Promise<boolean>, ReactNode] {
  const [question, setQuestion] = useState<Question | null>(null);
  const answer = useRef<((yes: boolean) => void) | null>(null);

  const settle = useCallback((yes: boolean) => {
    answer.current?.(yes);
    answer.current = null;
    setQuestion(null);
  }, []);
  // Leaving the page is a "no", so nothing waits for ever.
  useEffect(() => () => answer.current?.(false), []);

  const ask = useCallback((next: Question) => {
    answer.current?.(false);
    setQuestion(next);
    return new Promise<boolean>((resolve) => {
      answer.current = resolve;
    });
  }, []);

  return [
    ask,
    question ? (
      <DashboardConfirmDialog
        open
        title={question.title}
        description={question.description}
        confirmLabel={question.confirmLabel}
        destructive={question.destructive}
        onClose={() => settle(false)}
        onConfirm={() => settle(true)}
      />
    ) : null,
  ];
}
