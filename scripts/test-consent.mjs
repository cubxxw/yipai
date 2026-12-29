// Disposable isolated Playwright fixtures only. Real users always decide in the dialog.
export async function acceptTestDecisions(page) {
  await page.addInitScript(() => {
    new MutationObserver(() => {
      const approve = document.querySelector(
        'dialog.decision:not(.replacement)[open] button[value=yes]',
      );
      if (approve) approve.click();
    }).observe(document, { childList: true, subtree: true });
  });
}
