"use client";

import { RefreshCw, TriangleAlert } from "@/components/app-icon-shell";
import { useEffect } from "react";

import { Button } from "@/components/ui/button";
import { Card, CardBody } from "@/components/ui/card";

/**
 * What the user sees when a page fails to render.
 *
 * A finance app needs this more than most. Without a boundary, one malformed row
 * (an amount the mapper refuses, a currency the union does not cover) replaces the
 * whole screen with a stack trace. Worse, the alternative temptation is to swallow
 * the error and render zeros, which is not "we could not load this" but a specific
 * and wrong claim about someone's money.
 *
 * So: say plainly that the figures could not be loaded, offer a retry, and never
 * show a number that might be wrong.
 */
export default function Error({
  error,
  unstable_retry,
}: {
  error: Error & { digest?: string };
  unstable_retry: () => void;
}) {
  useEffect(() => {
    // The digest is what ties this to the server log entry; without it a user
    // report is unactionable.
    console.error("Page failed to render:", error.message, error.digest);
  }, [error]);

  return (
    <div className="space-y-4 pt-6">
      <Card>
        <CardBody className="space-y-3">
          <div className="flex items-start gap-2">
            <TriangleAlert size={20} className="text-outflow mt-0.5 shrink-0" aria-hidden="true" />
            <div>
              <h2 className="text-ink text-lg font-semibold">Could not load your figures</h2>
              <p className="text-ink-muted mt-1 text-sm">
                Please try again in a moment.
              </p>
            </div>
          </div>

          <Button onClick={unstable_retry} size="full">
            <RefreshCw size={16} aria-hidden="true" />
            Try again
          </Button>

          {error.digest ? (
            <p className="text-ink-faint text-center text-xs">
              Reference {error.digest}
            </p>
          ) : null}
        </CardBody>
      </Card>
    </div>
  );
}
