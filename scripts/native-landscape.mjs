// Locks the generated native projects to landscape. Safe to run repeatedly.
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const manifest = "android/app/src/main/AndroidManifest.xml";
if (existsSync(manifest)) {
  let xml = readFileSync(manifest, "utf8");
  xml = xml.replace(/\s*android:screenOrientation="[^"]*"/g, "");
  xml = xml.replace(/<activity\b/, '<activity\n            android:screenOrientation="sensorLandscape"');
  writeFileSync(manifest, xml);
  console.log("Android: sensorLandscape");
}

const plist = "ios/App/App/Info.plist";
if (existsSync(plist)) {
  let xml = readFileSync(plist, "utf8");
  const list = "<array>\n\t\t<string>UIInterfaceOrientationLandscapeLeft</string>\n\t\t<string>UIInterfaceOrientationLandscapeRight</string>\n\t</array>";
  xml = xml.replace(/(<key>UISupportedInterfaceOrientations(?:~ipad)?<\/key>\s*)<array>[\s\S]*?<\/array>/g, `$1${list}`);
  if (!xml.includes("UIRequiresFullScreen")) xml = xml.replace(/<\/dict>\s*<\/plist>\s*$/, "\t<key>UIRequiresFullScreen</key>\n\t<true/>\n</dict>\n</plist>\n");
  writeFileSync(plist, xml);
  console.log("iOS: landscape only");
}
