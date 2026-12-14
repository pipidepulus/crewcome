export function MapStatusOverlay({
  isReady,
  error,
  loadingMessage,
}: {
  isReady: boolean;
  error: string | null;
  loadingMessage: string;
}) {
  if (error) {
    return (
      <div
        className="pointer-events-none absolute inset-x-3 top-14 z-10 rounded-md border border-red-300 bg-white/95 p-3 text-sm text-red-800 shadow-sm"
        role="alert"
        aria-live="assertive"
      >
        <span className="font-semibold">Map unavailable:</span> {error}
      </div>
    );
  }

  if (isReady) return null;

  return (
    <div
      className="pointer-events-none absolute inset-0 z-10 grid place-items-center bg-muted/50"
      role="status"
      aria-live="polite"
    >
      <span className="rounded-md bg-card px-3 py-2 text-xs text-muted-foreground">
        {loadingMessage}
      </span>
    </div>
  );
}
