// Ajoute les permissions Bluetooth au manifeste Android
import {readFileSync, writeFileSync} from "node:fs";
const f="android/app/src/main/AndroidManifest.xml";
let x=readFileSync(f,"utf8");
if(!x.includes("BLUETOOTH_CONNECT")){
  if(!x.includes("xmlns:tools"))x=x.replace("<manifest ",'<manifest xmlns:tools="http://schemas.android.com/tools" ');
  const perms=`
    <uses-permission android:name="android.permission.BLUETOOTH" android:maxSdkVersion="30" />
    <uses-permission android:name="android.permission.BLUETOOTH_ADMIN" android:maxSdkVersion="30" />
    <uses-permission android:name="android.permission.BLUETOOTH_CONNECT" />
    <uses-permission android:name="android.permission.BLUETOOTH_SCAN" android:usesPermissionFlags="neverForLocation" tools:targetApi="s" />
    <uses-permission android:name="android.permission.ACCESS_COARSE_LOCATION" android:maxSdkVersion="30" />
    <uses-permission android:name="android.permission.ACCESS_FINE_LOCATION" android:maxSdkVersion="30" />
    <uses-feature android:name="android.hardware.bluetooth" android:required="false" />
    <uses-feature android:name="android.hardware.bluetooth_le" android:required="false" />
`;
  x=x.replace("<application",perms+"\n    <application");
  writeFileSync(f,x);
  console.log("Permissions Bluetooth ajoutées.");
}
