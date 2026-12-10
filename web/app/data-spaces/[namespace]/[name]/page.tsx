"use client";

// One data space's files: the browser, and the preview drawer it opens.
//
// `params` arrives as a Promise (Next 15 and later); React 18 has no `use()` to
// hand it to, so it is unwrapped in an effect. The browser reads its `?path=`
// search param, which is why it sits behind a Suspense boundary: that is what
// Next requires of a client hook reading the URL.

import { Box, CircularProgress } from "@mui/material";
import { Suspense, useEffect, useState } from "react";

import { FileBrowser } from "@/components/dataspaces/FileBrowser";

export default function DataSpacePage({ params }: { params: Promise<{ namespace: string; name: string }> }) {
  const [ids, setIds] = useState<{ namespace: string; name: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    params.then((p) => {
      if (!cancelled) setIds(p);
    });
    return () => {
      cancelled = true;
    };
  }, [params]);

  const pending = (
    <Box sx={{ display: "flex", justifyContent: "center", p: 6 }}>
      <CircularProgress size={28} />
    </Box>
  );

  if (!ids) return pending;

  return (
    <Suspense fallback={pending}>
      <FileBrowser namespace={ids.namespace} name={ids.name} />
    </Suspense>
  );
}
