"use client";

import * as React from "react";
import { AlertDialog as AlertDialogPrimitive } from "@base-ui/react/alert-dialog";

import { cn } from "@/lib/utils";

function AlertDialog<Payload = unknown>({
  children,
  ...props
}: AlertDialogPrimitive.Root.Props<Payload>) {
  return (
    <AlertDialogPrimitive.Root<Payload> {...props}>
      {children as React.ReactNode}
    </AlertDialogPrimitive.Root>
  );
}

function AlertDialogTrigger({
  className,
  ...props
}: AlertDialogPrimitive.Trigger.Props) {
  return (
    <AlertDialogPrimitive.Trigger
      data-slot="alert-dialog-trigger"
      className={cn(className)}
      {...props}
    />
  );
}

function AlertDialogPortal({
  ...props
}: AlertDialogPrimitive.Portal.Props) {
  return <AlertDialogPrimitive.Portal data-slot="alert-dialog-portal" {...props} />;
}

function AlertDialogContent({
  className,
  size = "default",
  ...props
}: AlertDialogPrimitive.Popup.Props & { size?: "sm" | "default" }) {
  return (
    <AlertDialogPrimitive.Portal>
      <AlertDialogPrimitive.Backdrop
        className={cn(
          "fixed inset-0 z-50 bg-black/80 backdrop-blur-sm data-starting-style:opacity-0 data-ending-style:opacity-0 transition-opacity duration-200",
        )}
      />
      {/* The viewport centers the popup; the popup itself has no positioning of its own. */}
      <AlertDialogPrimitive.Viewport
        className="fixed inset-0 z-50 flex items-center justify-center p-4"
      >
        <AlertDialogPrimitive.Popup
          data-slot="alert-dialog-content"
          data-size={size}
          className={cn(
            "flex w-full flex-col gap-4 rounded-2xl border border-[#4A4A4A] bg-[#242424] p-5 text-[#EDEDED] shadow-2xl shadow-black/90 outline-none transition-all duration-200 data-starting-style:opacity-0 data-starting-style:scale-95 data-ending-style:opacity-0 data-ending-style:scale-95",
            size === "sm" && "max-w-sm",
            size === "default" && "max-w-md",
            className,
          )}
          {...props}
        />
      </AlertDialogPrimitive.Viewport>
    </AlertDialogPrimitive.Portal>
  );
}

function AlertDialogHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="alert-dialog-header"
      className={cn(
        // The media icon sits in its own column beside the text, as in the
        // shadcn composition: grid with two columns when there is a media.
        "grid gap-x-3 gap-y-2 sm:grid-cols-[auto_1fr] text-center sm:text-left",
        "[&>[data-slot=alert-dialog-media]]:col-start-1 [&>[data-slot=alert-dialog-media]]:row-start-1 [&>[data-slot=alert-dialog-media]]:row-span-2 [&>[data-slot=alert-dialog-media]]:self-start",
        "[&>[data-slot=alert-dialog-title]]:col-start-2 [&>[data-slot=alert-dialog-title]]:row-start-1",
        "[&>[data-slot=alert-dialog-description]]:col-start-2 [&>[data-slot=alert-dialog-description]]:row-start-2",
        className,
      )}
      {...props}
    />
  );
}

function AlertDialogFooter({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="alert-dialog-footer"
      className={cn(
        "flex flex-col-reverse gap-2 sm:flex-row sm:justify-end",
        className,
      )}
      {...props}
    />
  );
}

function AlertDialogTitle({
  className,
  ...props
}: AlertDialogPrimitive.Title.Props) {
  return (
    <AlertDialogPrimitive.Title
      data-slot="alert-dialog-title"
      className={cn("text-base font-bold text-[#FFFFFF] tracking-tight", className)}
      {...props}
    />
  );
}

function AlertDialogDescription({
  className,
  ...props
}: AlertDialogPrimitive.Description.Props) {
  return (
    <AlertDialogPrimitive.Description
      data-slot="alert-dialog-description"
      className={cn("text-xs sm:text-sm text-[#8F8F8F] leading-relaxed", className)}
      {...props}
    />
  );
}

function AlertDialogMedia({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="alert-dialog-media"
      className={cn(
        "flex h-10 w-10 items-center justify-center rounded-full bg-rose-500/15 text-rose-400",
        className,
      )}
      {...props}
    />
  );
}

function AlertDialogAction({
  className,
  variant = "default",
  ...props
}: AlertDialogPrimitive.Close.Props & { variant?: "default" | "destructive" }) {
  return (
    <AlertDialogPrimitive.Close
      data-slot="alert-dialog-action"
      data-variant={variant}
      className={cn(
        "inline-flex h-9 items-center justify-center rounded-xl px-4 text-xs font-bold transition-all cursor-pointer disabled:pointer-events-none disabled:opacity-50",
        variant === "default"
          ? "bg-[#3ECF8E] text-[#1C1C1C] shadow-lg shadow-[#3ECF8E]/25 hover:bg-[#24B47E]"
          : "bg-rose-500 text-white shadow-lg shadow-rose-500/25 hover:bg-rose-400",
        className,
      )}
      {...props}
    />
  );
}

function AlertDialogCancel({
  className,
  ...props
}: AlertDialogPrimitive.Close.Props) {
  return (
    <AlertDialogPrimitive.Close
      data-slot="alert-dialog-cancel"
      className={cn(
        "inline-flex h-9 items-center justify-center rounded-xl border border-[#4A4A4A] px-4 text-xs font-semibold text-[#B5B5B5] transition-colors hover:bg-[#333333] hover:text-white cursor-pointer disabled:pointer-events-none disabled:opacity-50",
        className,
      )}
      {...props}
    />
  );
}

export {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogMedia,
  AlertDialogPortal,
  AlertDialogTitle,
  AlertDialogTrigger,
};
