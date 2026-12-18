package com.circlenote.standalone;

import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import androidx.appcompat.app.AlertDialog;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.regex.Pattern;

@CapacitorPlugin(name = "JournalLinks")
public class JournalLinks extends Plugin {
    private static final Pattern MESSAGE = Pattern.compile(
        "https://applink\\.feishu\\.cn/client/chat/open\\?openChatId=oc_[a-f0-9]{32}&position=[0-9]{1,12}");

    @PluginMethod public void openMessage(PluginCall call) {
        String url = call.getString("url", "");
        if (!MESSAGE.matcher(url).matches()) {
            call.reject("消息链接无效。");
            return;
        }
        getActivity().runOnUiThread(() -> {
            Uri web = Uri.parse(url);
            Intent nativeLink = new Intent(Intent.ACTION_VIEW, web.buildUpon().scheme("lark").build())
                .setPackage("com.ss.android.lark");
            try {
                getActivity().startActivity(nativeLink);
            } catch (ActivityNotFoundException unavailable) {
                try {
                    getActivity().startActivity(new Intent(Intent.ACTION_VIEW, web));
                } catch (ActivityNotFoundException noBrowser) {
                    new AlertDialog.Builder(getActivity()).setMessage("当前设备没有可打开这条消息的应用。")
                        .setPositiveButton("复制消息链接", (dialog, which) -> {
                            ClipboardManager clipboard = (ClipboardManager) getActivity().getSystemService(Context.CLIPBOARD_SERVICE);
                            clipboard.setPrimaryClip(ClipData.newPlainText("飞书原消息", url));
                        }).setNegativeButton("关闭", null).show();
                }
            }
            call.resolve();
        });
    }
}
