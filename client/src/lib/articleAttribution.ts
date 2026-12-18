/**
 * Why an article from beyond the reader's follows is on their page: the one
 * line no other client can print, worded once for every surface that says it
 * (the reading grid, the dashboard's row). The count is literally what it
 * says: how many accounts the reader FOLLOWS also follow this author
 * (co-follows from real kind-3 lists), the same number that feeds the ranking
 * (hooks/useNetworkArticles), so the claim and the maths can't diverge.
 */
export function articleAttribution(author: { trustedFollowerCount: number }): string {
  const n = author.trustedFollowerCount;
  return n > 0 ? `Followed by ${n} account${n === 1 ? "" : "s"} you trust` : "In your extended network";
}
