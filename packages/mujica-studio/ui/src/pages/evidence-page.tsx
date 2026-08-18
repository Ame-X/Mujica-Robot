import * as React from "react";
import { ScrollText } from "lucide-react";
import { PageHeading } from "@/components/page-state";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";

function sameOriginContentHeight(frame: HTMLIFrameElement): number | undefined {
  const doc = frame.contentDocument;
  if (!doc) {
    return undefined;
  }
  const height = Math.max(doc.documentElement.scrollHeight, doc.body?.scrollHeight ?? 0);
  return height > 0 ? height : undefined;
}

export function EvidencePage(): React.JSX.Element {
  const iframeRef = React.useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = React.useState<number>();

  const fitToContent = React.useCallback(() => {
    const frame = iframeRef.current;
    if (!frame) {
      return;
    }
    const next = sameOriginContentHeight(frame);
    if (next !== undefined) {
      setHeight(next);
    }
  }, []);

  React.useEffect(() => {
    const frame = iframeRef.current;
    if (!frame) {
      return;
    }

    let observer: ResizeObserver | undefined;
    const observe = (): void => {
      observer?.disconnect();
      const root = frame.contentDocument?.documentElement;
      if (!root || typeof ResizeObserver === "undefined") {
        return;
      }
      observer = new ResizeObserver(fitToContent);
      observer.observe(root);
      if (frame.contentDocument?.body) {
        observer.observe(frame.contentDocument.body);
      }
    };

    const onLoad = (): void => {
      fitToContent();
      observe();
    };
    frame.addEventListener("load", onLoad);
    if (frame.contentDocument?.readyState === "complete") {
      onLoad();
    }
    return () => {
      frame.removeEventListener("load", onLoad);
      observer?.disconnect();
    };
  }, [fitToContent]);

  return (
    <>
      <PageHeading
        eyebrow="Complete debugger"
        title="Full evidence projection"
        description="The original comprehensive debugger remains available while its evidence panels move into typed, route-owned React pages."
        aside={<Badge variant="secondary"><ScrollText className="size-3" /> immutable legacy projection</Badge>}
      />
      <Card>
        <iframe
          ref={iframeRef}
          title="Complete Mujica evidence debugger"
          src="./legacy.html"
          className="min-h-[calc(100vh-16rem)] w-full border-0 bg-[#0b1015]"
          style={height === undefined ? undefined : { height }}
        />
      </Card>
    </>
  );
}
