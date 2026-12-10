"use client";

// 数据空间 — the list of the managed spaces in one namespace.
//
// It is a client component because every value in it comes from the BFF, which
// reads the cluster live: there is nothing here to prerender.

import { DataSpacesPage } from "@/components/dataspaces/DataSpacesPage";

export default function Page() {
  return <DataSpacesPage />;
}
