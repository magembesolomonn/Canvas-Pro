#import <AppKit/AppKit.h>
#import <Carbon/Carbon.h>
#include <node_api.h>

static id monitor;
static __weak NSWindow *window;
static napi_threadsafe_function shortcut;

static void stopMonitoring(void *data) {
    if (monitor) [NSEvent removeMonitor:monitor];
    monitor = nil;
    window = nil;
    if (shortcut) napi_release_threadsafe_function(shortcut, napi_tsfn_abort);
    shortcut = NULL;
}

static void callShortcut(napi_env env, napi_value callback, void *context, void *data) {
    if (!env || !callback) return;
    napi_value receiver;
    napi_get_undefined(env, &receiver);
    napi_call_function(env, receiver, callback, 0, NULL, NULL);
}

static napi_value install(napi_env env, napi_callback_info info) {
    size_t argc = 2, size = 0;
    napi_value args[2], name;
    void *buffer;
    if (napi_get_cb_info(env, info, &argc, args, NULL, NULL) != napi_ok || argc != 2 ||
        napi_get_buffer_info(env, args[0], &buffer, &size) != napi_ok || size != sizeof(void *)) {
        napi_throw_type_error(env, NULL, "Expected a native window handle and callback");
        return NULL;
    }
    if (monitor) {
        napi_remove_env_cleanup_hook(env, stopMonitoring, NULL);
        stopMonitoring(NULL);
    }

    void *handle;
    memcpy(&handle, buffer, sizeof(handle));
    window = [(__bridge NSView *)handle window];
    napi_create_string_utf8(env, "Canvas Pro window shortcut", NAPI_AUTO_LENGTH, &name);
    if (!window || napi_create_threadsafe_function(env, args[1], NULL, name, 1, 1,
            NULL, NULL, NULL, callShortcut, &shortcut) != napi_ok) {
        napi_throw_error(env, NULL, "Could not register the window shortcut");
        return NULL;
    }
    napi_unref_threadsafe_function(env, shortcut);
    napi_add_env_cleanup_hook(env, stopMonitoring, NULL);

    monitor = [NSEvent addLocalMonitorForEventsMatchingMask:NSEventMaskKeyDown handler:^NSEvent *(NSEvent *event) {
        const NSEventModifierFlags required = NSEventModifierFlagFunction | NSEventModifierFlagShift;
        const NSEventModifierFlags modifiers = required | NSEventModifierFlagCommand | NSEventModifierFlagControl | NSEventModifierFlagOption;
        if (!window || event.window != window || (event.modifierFlags & modifiers) != required ||
            (event.keyCode != kVK_ANSI_F && ![event.charactersIgnoringModifiers.lowercaseString isEqualToString:@"f"])) return event;
        if (!event.isARepeat) napi_call_threadsafe_function(shortcut, NULL, napi_tsfn_nonblocking);
        return nil;
    }];
    return NULL;
}

static napi_value uninstall(napi_env env, napi_callback_info info) {
    if (monitor) napi_remove_env_cleanup_hook(env, stopMonitoring, NULL);
    stopMonitoring(NULL);
    return NULL;
}

static napi_value applicationsForFile(napi_env env, napi_callback_info info) {
    size_t argc = 1, size;
    napi_value arg, result;
    void *bytes;
    if (napi_get_cb_info(env, info, &argc, &arg, NULL, NULL) != napi_ok || argc != 1 ||
        napi_get_buffer_info(env, arg, &bytes, &size) != napi_ok) {
        napi_throw_type_error(env, NULL, "Expected a file path buffer");
        return NULL;
    }
    @autoreleasepool {
        NSString *file = [[NSString alloc] initWithBytes:bytes length:size encoding:NSUTF8StringEncoding];
        napi_create_array(env, &result);
        if (!file.length) return result;
        NSURL *url = [NSURL fileURLWithPath:file isDirectory:NO];
        uint32_t index = 0;
        for (NSURL *application in [NSWorkspace.sharedWorkspace URLsForApplicationsToOpenURL:url]) {
            NSString *path = application.path;
            if (!path.length) continue;
            NSString *name = [[NSFileManager.defaultManager displayNameAtPath:path] stringByDeletingPathExtension];
            napi_value entry, applicationPath, applicationName;
            napi_create_object(env, &entry);
            napi_create_string_utf8(env, path.UTF8String, NAPI_AUTO_LENGTH, &applicationPath);
            napi_create_string_utf8(env, name.UTF8String, NAPI_AUTO_LENGTH, &applicationName);
            napi_set_named_property(env, entry, "path", applicationPath);
            napi_set_named_property(env, entry, "name", applicationName);
            NSString *identifier = [NSBundle bundleWithURL:application].bundleIdentifier;
            if (identifier.length) {
                napi_value bundleIdentifier;
                napi_create_string_utf8(env, identifier.UTF8String, NAPI_AUTO_LENGTH, &bundleIdentifier);
                napi_set_named_property(env, entry, "bundleIdentifier", bundleIdentifier);
            }
            napi_set_element(env, result, index++, entry);
        }
    }
    return result;
}

static napi_value postTestKey(napi_env env, napi_callback_info info) {
    size_t argc = 1;
    napi_value flag;
    bool fn = false;
    if (napi_get_cb_info(env, info, &argc, &flag, NULL, NULL) != napi_ok || argc != 1 ||
        napi_get_value_bool(env, flag, &fn) != napi_ok || !window) return NULL;
    NSEventModifierFlags modifiers = NSEventModifierFlagShift | (fn ? NSEventModifierFlagFunction : 0);
    NSEvent *event = [NSEvent keyEventWithType:NSEventTypeKeyDown location:NSZeroPoint modifierFlags:modifiers
                                    timestamp:NSProcessInfo.processInfo.systemUptime windowNumber:window.windowNumber
                                      context:nil characters:@"F" charactersIgnoringModifiers:@"F" isARepeat:NO keyCode:kVK_ANSI_F];
    [NSApp postEvent:event atStart:NO];
    return NULL;
}

NAPI_MODULE_INIT() {
    const napi_property_descriptor properties[] = {
        { .utf8name = "install", .method = install },
        { .utf8name = "uninstall", .method = uninstall },
        { .utf8name = "applicationsForFile", .method = applicationsForFile },
        { .utf8name = "postTestKey", .method = postTestKey }
    };
    napi_define_properties(env, exports, getenv("ASSET_TEST_MODE") ? 4 : 3, properties);
    return exports;
}
