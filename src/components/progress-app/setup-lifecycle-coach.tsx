import Link from "next/link";
import { CheckCircle2, ChevronRight, Circle, Rocket } from "lucide-react";
import type { SiteSetupLifecycle } from "@/lib/progress-setup-lifecycle";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";

function CoachCta({
  action,
  compact = false,
}: {
  action: { label: string; href: string } | null;
  compact?: boolean;
}) {
  if (!action) return null;
  return (
    <Link href={action.href} className="shrink-0">
      <Button
        size={compact ? "sm" : "default"}
        className={`font-semibold shadow-sm ring-2 ring-emerald-500/60 ring-offset-2 motion-safe:animate-pulse ${
          compact ? "h-9 px-3 text-sm" : "h-11 px-4 text-[15px]"
        }`}
      >
        {action.label}
      </Button>
    </Link>
  );
}

/**
 * Slim contextual bar for Wing/Floor/Flat/Room pages — the same "what
 * to click next" state as the site coach, without the full stepper.
 */
export function SetupNextStepBar({
  lifecycle,
}: {
  lifecycle: SiteSetupLifecycle;
}) {
  if (lifecycle.complete) {
    return (
      <div className="motion-safe:animate-in motion-safe:fade-in rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm font-semibold text-emerald-800">
        ✓ Site setup complete — live on the mobile app
      </div>
    );
  }
  return (
    <div className="motion-safe:animate-in motion-safe:fade-in flex flex-col gap-3 rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0 text-sm font-semibold text-sky-950">
        {lifecycle.headline}
      </div>
      <CoachCta action={lifecycle.primaryAction} compact />
    </div>
  );
}

/**
 * Interactive six-step setup tracker for the top of Site Detail.
 * Each step is plain English, and the active step always points at the
 * exact page/section needed next.
 */
export function SetupLifecycleCoach({
  lifecycle,
  canManage = true,
}: {
  lifecycle: SiteSetupLifecycle;
  canManage?: boolean;
}) {
  if (lifecycle.complete) {
    return (
      <details className="group motion-safe:animate-in motion-safe:fade-in rounded-xl border border-emerald-200 bg-emerald-50 shadow-sm open:bg-white">
        <summary className="flex cursor-pointer list-none items-center justify-between px-4 py-3 text-sm font-bold text-emerald-800">
          <span className="flex items-center gap-2">
            <CheckCircle2 className="h-5 w-5" />
            ✓ Site Setup Complete — Live on Mobile App
          </span>
          <ChevronRight className="h-4 w-4 transition-transform group-open:rotate-90" />
        </summary>
        <div className="grid gap-2 border-t border-emerald-100 px-4 py-3 sm:grid-cols-3 lg:grid-cols-6">
          {lifecycle.steps.map((step) => (
            <div key={step.key} className="flex items-center gap-2 text-sm font-medium text-zinc-700">
              <CheckCircle2 className="h-4 w-4 text-emerald-600" />
              {step.title}
            </div>
          ))}
        </div>
      </details>
    );
  }

  return (
    <Card className="motion-safe:animate-in motion-safe:fade-in overflow-hidden border-sky-200 shadow-sm">
      <CardContent className="p-0">
        <div className="grid grid-cols-2 gap-px bg-zinc-100 sm:grid-cols-3 lg:grid-cols-6">
          {lifecycle.steps.map((step) => {
            const done = step.status === "done";
            const current = step.status === "current";
            return (
              <div
                key={step.key}
                className={`min-h-20 px-3 py-3 ${
                  done
                    ? "bg-emerald-50"
                    : current
                      ? "bg-sky-50"
                      : "bg-white"
                }`}
              >
                <div className="flex items-center gap-2">
                  {done ? (
                    <CheckCircle2 className="h-5 w-5 text-emerald-600" />
                  ) : (
                    <Circle
                      className={`h-5 w-5 ${current ? "fill-sky-600 text-sky-600" : "text-zinc-300"}`}
                    />
                  )}
                  <span
                    className={`text-xs font-bold uppercase tracking-wide ${
                      done ? "text-emerald-700" : current ? "text-sky-700" : "text-zinc-400"
                    }`}
                  >
                    Step {step.index}
                  </span>
                </div>
                <div className={`mt-1 text-sm font-semibold ${done ? "text-emerald-900" : current ? "text-sky-950" : "text-zinc-500"}`}>
                  {step.title}
                </div>
                <div className={`mt-0.5 text-xs ${done ? "text-emerald-700" : current ? "text-sky-800" : "text-zinc-400"}`}>
                  {step.detail}
                </div>
              </div>
            );
          })}
        </div>

        <div className="border-t border-zinc-100 bg-sky-50 px-4 py-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex min-w-0 items-start gap-3">
              <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-sky-600 text-white">
                <Rocket className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-bold uppercase tracking-wide text-sky-700">
                  Next Recommended Action
                </div>
                <div className="mt-1 text-[15px] font-semibold text-sky-950">
                  {lifecycle.headline}
                </div>
                {lifecycle.hint && (
                  <div className="mt-2 text-sm font-medium text-zinc-700">
                    {lifecycle.hint.text}
                  </div>
                )}
              </div>
            </div>
            {canManage && (
              <div className="flex shrink-0 flex-wrap gap-2">
                <CoachCta action={lifecycle.primaryAction} />
                {lifecycle.hint?.action && (
                  <Link href={lifecycle.hint.action.href}>
                    <Button variant="outline" className="h-11 px-4 text-[15px] font-semibold">
                      {lifecycle.hint.action.label}
                    </Button>
                  </Link>
                )}
              </div>
            )}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
