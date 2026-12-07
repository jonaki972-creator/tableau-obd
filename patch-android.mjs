// Prépare le projet Android : permissions Bluetooth, service au premier plan (surveillance en arrière-plan),
// notifications et icône de notification. Chaque bloc est ajouté une seule fois (le script peut être relancé).
import {readFileSync, writeFileSync, mkdirSync, existsSync} from "node:fs";

const f="android/app/src/main/AndroidManifest.xml";
let x=readFileSync(f,"utf8"),done=[];
const before=(txt,tag)=>x.replace(tag,txt+"\n    "+tag);

if(!x.includes("xmlns:tools"))x=x.replace("<manifest ",'<manifest xmlns:tools="http://schemas.android.com/tools" ');

// 1. Bluetooth
if(!x.includes("BLUETOOTH_CONNECT")){
  x=before(`<uses-permission android:name="android.permission.BLUETOOTH" android:maxSdkVersion="30" />
    <uses-permission android:name="android.permission.BLUETOOTH_ADMIN" android:maxSdkVersion="30" />
    <uses-permission android:name="android.permission.BLUETOOTH_CONNECT" />
    <uses-permission android:name="android.permission.BLUETOOTH_SCAN" android:usesPermissionFlags="neverForLocation" tools:targetApi="s" />
    <uses-permission android:name="android.permission.ACCESS_COARSE_LOCATION" android:maxSdkVersion="30" />
    <uses-permission android:name="android.permission.ACCESS_FINE_LOCATION" android:maxSdkVersion="30" />
    <uses-feature android:name="android.hardware.bluetooth" android:required="false" />
    <uses-feature android:name="android.hardware.bluetooth_le" android:required="false" />`,"<application");
  done.push("permissions Bluetooth");
}

// 2. Service au premier plan de type « appareil connecté » (adaptateur Bluetooth), processeur éveillé, notifications
if(!x.includes("FOREGROUND_SERVICE_CONNECTED_DEVICE")){
  x=before(`<uses-permission android:name="android.permission.FOREGROUND_SERVICE" />
    <uses-permission android:name="android.permission.FOREGROUND_SERVICE_CONNECTED_DEVICE" />
    <uses-permission android:name="android.permission.WAKE_LOCK" />
    <uses-permission android:name="android.permission.POST_NOTIFICATIONS" />`,"<application");
  done.push("permissions service au premier plan");
}

// 3. Service et récepteur du plugin @capawesome-team/capacitor-android-foreground-service
if(!x.includes("AndroidForegroundService")){
  x=x.replace("</application>",`    <receiver android:name="io.capawesome.capacitorjs.plugins.foregroundservice.NotificationActionBroadcastReceiver" android:exported="false" />
        <service android:name="io.capawesome.capacitorjs.plugins.foregroundservice.AndroidForegroundService" android:foregroundServiceType="connectedDevice" android:exported="false" />
    </application>`);
  done.push("service au premier plan");
}
if(done.length)writeFileSync(f,x);

// 4. Icône de la barre d'état pour les notifications (cadran blanc)
const d="android/app/src/main/res/drawable",ic=d+"/ic_stat_obd.xml";
if(!existsSync(ic)){
  mkdirSync(d,{recursive:true});
  writeFileSync(ic,`<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="24dp" android:height="24dp" android:viewportWidth="24" android:viewportHeight="24">
    <path android:fillColor="#FFFFFFFF" android:fillType="evenOdd"
        android:pathData="M12,3A9,9 0 1,0 12,21A9,9 0 1,0 12,3Z M12,5A7,7 0 1,1 12,19A7,7 0 1,1 12,5Z" />
    <path android:fillColor="#FFFFFFFF"
        android:pathData="M11.1,12.9L15.9,7.4L13.1,13.9Z M12,10.8A1.6,1.6 0 1,0 12,14A1.6,1.6 0 1,0 12,10.8Z" />
</vector>
`);
  done.push("icône de notification");
}
console.log(done.length?"Android préparé : "+done.join(", ")+".":"Android déjà préparé.");
