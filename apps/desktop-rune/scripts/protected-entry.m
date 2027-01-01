// Standalone macOS check. The alert below is the real AppKit implementation.
// Only this process's own modal is inspected. Never submit, authorize or save.
#import "../../../packages/desktop-core/src/website/prompt.m"
#include <stdatomic.h>
#include <assert.h>

static atomic_bool cancellation;
static bool cancelled(void *unused) {
    (void)unused;
    return atomic_load(&cancellation);
}
static void collect(NSView *view, NSMutableArray<NSSecureTextField *> *fields) {
    if ([view isKindOfClass:NSSecureTextField.class]) [fields addObject:(NSSecureTextField *)view];
    for (NSView *child in view.subviews) collect(child, fields);
}
static void runCase(BOOL verification) {
    atomic_store(&cancellation, false);
    __block BOOL done = NO, shown = NO;
    __block NSMutableArray<NSSecureTextField *> *fields = [NSMutableArray array];
    NSDate *deadline = [NSDate dateWithTimeIntervalSinceNow:5];
    NSTimer *watch = [NSTimer timerWithTimeInterval:0.05 repeats:YES block:^(NSTimer *unused) {
        (void)unused;
        if (deadline.timeIntervalSinceNow < 0) atomic_store(&cancellation, true);
        NSWindow *window = NSApp.modalWindow;
        if (shown || !window.visible) return;
        assert(IsSecureEventInputEnabled());
        collect(window.contentView, fields);
        assert(fields.count == (verification ? 1 : 2));
        for (NSSecureTextField *field in fields) {
            assert([field isKindOfClass:NgertiinLoginField.class]);
            assert([field.cell isKindOfClass:NSSecureTextFieldCell.class]);
            assert(!field.accessibilityValue);
            field.editable = NO;
            field.stringValue = NSUUID.UUID.UUIDString;
            assert(!field.accessibilityValue);
        }
        shown = YES;
        atomic_store(&cancellation, true);
    }];
    [NSRunLoop.currentRunLoop addTimer:watch forMode:NSModalPanelRunLoopMode];
    dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED,0), ^{
        char username[513] = {0}, password[4097] = {0};
        int outcome = ngertiin_login_prompt("https://synthetic-test.invalid/do-not-enter-data",
            verification, false, NULL, cancelled, username, sizeof username, password, sizeof password);
        assert(outcome == 0 && !username[0] && !password[0]);
        dispatch_async(dispatch_get_main_queue(), ^{ done = YES; });
    });
    while (!done && deadline.timeIntervalSinceNow > -1)
        CFRunLoopRunInMode(kCFRunLoopDefaultMode, 0.05, true);
    [watch invalidate];
    assert(done && shown && !NSApp.modalWindow && !IsSecureEventInputEnabled());
    for (NSSecureTextField *field in fields) assert(!field.stringValue.length);
    puts(verification ? "PASS visible verification alert cancelled and cleared" : "PASS visible login alert cancelled and cleared");
}
int main(void) {
    @autoreleasepool {
        [NSApplication sharedApplication];
        [NSApp setActivationPolicy:NSApplicationActivationPolicyAccessory];
        [NSApp finishLaunching];
        [NSApp activate];
        // Ignore keyboard input so personal text cannot reach the test window.
        id monitor = [NSEvent addLocalMonitorForEventsMatchingMask:NSEventMaskKeyDown
            handler:^NSEvent *(NSEvent *unused) {
                (void)unused;
                return nil;
            }];
        runCase(NO);
        runCase(YES);
        [NSEvent removeMonitor:monitor];
    }
    return 0;
}
