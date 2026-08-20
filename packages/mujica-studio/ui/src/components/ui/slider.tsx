import * as React from "react";
import * as SliderPrimitive from "@radix-ui/react-slider";
import { cn } from "@/lib/utils";

export function Slider({
  className,
  ...props
}: React.ComponentProps<typeof SliderPrimitive.Root>): React.JSX.Element {
  const { "aria-label": ariaLabel, "aria-valuetext": ariaValueText, ...rootProps } = props;
  return (
    <SliderPrimitive.Root
      data-slot="slider"
      aria-label={ariaLabel}
      aria-valuetext={ariaValueText}
      className={cn("relative flex w-full touch-none select-none items-center py-2", className)}
      {...rootProps}
    >
      <SliderPrimitive.Track className="relative h-2 w-full grow overflow-hidden rounded-full bg-white/10">
        <SliderPrimitive.Range className="absolute h-full bg-cyan-300" />
      </SliderPrimitive.Track>
      <SliderPrimitive.Thumb
        aria-label={ariaLabel}
        aria-valuetext={ariaValueText}
        className="relative block size-5 cursor-grab rounded-full border-2 border-slate-950 bg-cyan-200 shadow-[0_0_0_3px_rgba(103,232,249,0.16)] outline-none transition-transform hover:scale-110 focus-visible:ring-2 focus-visible:ring-cyan-200/70 active:cursor-grabbing after:absolute after:-inset-3 after:content-['']"
      />
    </SliderPrimitive.Root>
  );
}
