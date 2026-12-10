import { chromium } from "playwright";

export function launchTestBrowser() {
  if (process.platform === "darwin") {
    return chromium.launch({ channel: "chromium", args: ["--enable-gpu", "--use-angle=metal"] });
  }
  return chromium.launch({
    args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
  });
}

export function useLocalFonts(page) {
  // Keep browser checks independent of third-party font availability.
  return page.route(/^https:\/\/fonts\.(googleapis|gstatic)\.com\//, (route) => route.fulfill({ status: 204 }));
}
