# THIS FILE IS AUTO-GENERATED. DO NOT MODIFY!!

# Copyright 2020-2023 Tauri Programme within The Commons Conservancy
# SPDX-License-Identifier: Apache-2.0
# SPDX-License-Identifier: MIT

-keep class fr.robinmonteil.genealogie.* {
  native <methods>;
}

-keep class fr.robinmonteil.genealogie.WryActivity {
  public <init>(...);

  void setWebView(fr.robinmonteil.genealogie.RustWebView);
  java.lang.Class getAppClass(...);
  int getId();
  java.lang.String getVersion();
  int startActivity(...);
}

-keep class fr.robinmonteil.genealogie.Ipc {
  public <init>(...);

  @android.webkit.JavascriptInterface public <methods>;
}

-keep class fr.robinmonteil.genealogie.RustWebView {
  public <init>(...);

  void loadUrlMainThread(...);
  void loadHTMLMainThread(...);
  void evalScript(...);
  java.lang.String getCookies(java.lang.String);
  void clearAllBrowsingData();
}

-keep class fr.robinmonteil.genealogie.RustWebChromeClient,fr.robinmonteil.genealogie.RustWebViewClient {
  public <init>(...);
}
