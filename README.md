# ShutterVault

Windows 11 / macOS（Apple Silicon・Intel 両対応）で動く一眼レフ写真整理デスクトップアプリ＆iPhone連携ライブラリ。

## 配布ファイルの種類（GitHub Actions で自動生成）

- **Windows 用**: `ShutterVault-1.0.0-win-x64-Setup.exe`
- **MacBook (M1/M2/M3/M4 Apple Silicon) 用**: `ShutterVault-1.0.0-mac-arm64.dmg`
- **MacBook (Intel CPU) 用**: `ShutterVault-1.0.0-mac-x64.dmg`

## 初回起動時の注意（個人開発アプリのため）

### Windows の場合
「WindowsによってPCが保護されました」と表示されたら **「詳細情報」→「実行」** をクリックしてください。

### MacBook の場合
1. `.dmg` を開いて `ShutterVault` を **Applications** フォルダへドラッグします。
2. 未署名アプリの警告（「開発元が未確認のため開けません」または「壊れているため開けません」）が出た場合は、以下のどちらかで開けます：
   - **方法1**: アプリを右クリック（Control＋クリック）→「開く」→「開く」
   - **方法2（macOS Sequoia 以降で上記が出ない場合）**: ターミナルで次を1回実行
     ```bash
     xattr -cr /Applications/ShutterVault.app
     ```
