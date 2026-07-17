// This fires ONLY when the user clicks the toolbar icon — there is no
// content_scripts entry in the manifest, so nothing runs automatically
// on page load or in the background at any other time.
chrome.action.onClicked.addListener((tab) => {
  chrome.scripting.executeScript({
    target: { tabId: tab.id },
    files: ["exporter.js"]
  });
});
