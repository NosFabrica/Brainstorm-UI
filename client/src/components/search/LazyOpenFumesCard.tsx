import { Suspense, lazy, type ComponentProps } from "react";

// Plain `lazy`, as the poll card is (components/share/LazyPollCard): a tab of
// results need not load the OpenFumes card, nor the city list it says places
// with (lib/nearCity), until an OpenFumes record is in it.
const OpenFumesCard = lazy(() =>
  import("@/components/search/OpenFumesCard").then((m) => ({ default: m.OpenFumesCard })),
);

/** An OpenFumes record's card (components/search/OpenFumesCard), fetched the first time one is shown. */
export function LazyOpenFumesCard(props: ComponentProps<typeof OpenFumesCard>) {
  return (
    <Suspense fallback={<div className="h-full min-h-[7.5rem]" aria-hidden="true" />}>
      <OpenFumesCard {...props} />
    </Suspense>
  );
}
