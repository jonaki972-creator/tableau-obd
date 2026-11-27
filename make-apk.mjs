// Construit l'APK de debug (installable directement) : node make-apk.mjs
import {execSync} from "node:child_process";
import {existsSync, mkdirSync, copyFileSync} from "node:fs";
const sh=(c,o={})=>{console.log("\n> "+c);execSync(c,{stdio:"inherit",...o})};

// 1. Fabrication de la page web (src -> www)
mkdirSync("www",{recursive:true});
copyFileSync("index.html","www/index.html");
sh("npx esbuild main.js --bundle --format=iife --minify --outfile=www/app.js");

// 2. Projet Android (créé une seule fois) + permissions Bluetooth
if(!existsSync("android"))sh("npx cap add android");
sh("node patch-android.mjs");
sh("npx cap sync android");

// 3. Compilation
const win=process.platform==="win32";
sh(win?"gradlew.bat assembleDebug":"./gradlew assembleDebug",{cwd:"android"});
console.log("\nAPK prêt : android/app/build/outputs/apk/debug/app-debug.apk");
