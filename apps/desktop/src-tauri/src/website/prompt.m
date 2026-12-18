#import <AppKit/AppKit.h>
#import <Carbon/Carbon.h>
#import <Security/Security.h>
#import <LocalAuthentication/LocalAuthentication.h>

// Called off the main thread. Only the semaphore and result escape into the reply.
int ngertiin_confirm_login(const char *url, bool idLang,
                           void *flag, bool (*cancelled)(void *)) {
    @autoreleasepool {
        if (cancelled(flag)) return 0;
        LAContext *context = [LAContext new];
        context.touchIDAuthenticationAllowableReuseDuration = 0;
        NSString *reason = [NSString stringWithFormat:
            (idLang ? @"Izinkan satu login untuk membaca laporan kehadiran di %@"
                    : @"Allow one sign-in to read the attendance report at %@"),
            [NSString stringWithUTF8String:url]];
        dispatch_semaphore_t done = dispatch_semaphore_create(0);
        __block BOOL approved = NO;
        [context evaluatePolicy:LAPolicyDeviceOwnerAuthentication localizedReason:reason
                          reply:^(BOOL success, NSError * __unused error) {
            approved = success;
            dispatch_semaphore_signal(done);
        }];
        while (dispatch_semaphore_wait(done, dispatch_time(DISPATCH_TIME_NOW, 100 * NSEC_PER_MSEC))) {
            if (cancelled(flag)) {
                [context invalidate];
                return 0;
            }
        }
        [context invalidate];
        return approved && !cancelled(flag);
    }
}

// No WebView, accessibility value, clipboard shortcut, service or undo buffer
// is involved in entering either half of the login.
@interface NgertiinLoginField : NSSecureTextField
@end
@implementation NgertiinLoginField
- (BOOL)performKeyEquivalent:(NSEvent *)event {
    if (event.modifierFlags & NSEventModifierFlagCommand) return YES;
    return [super performKeyEquivalent:event];
}
- (NSMenu *)menuForEvent:(NSEvent *)event { return nil; }
- (id)accessibilityValue { return nil; }
@end

static NSSecureTextField *input(NSView *view, CGFloat y, NSString *label) {
    NSTextField *caption = [NSTextField labelWithString:label];
    CGFloat width = NSWidth(view.bounds);
    caption.font = [NSFont systemFontOfSize:12 weight:NSFontWeightMedium];
    caption.textColor = NSColor.secondaryLabelColor;
    caption.frame = NSMakeRect(0, y + 35, width, 18);
    [view addSubview:caption];
    NSSecureTextField *field = [[NgertiinLoginField alloc] initWithFrame:NSMakeRect(0, y, width, 30)];
    field.bezelStyle = NSTextFieldRoundedBezel;
    field.controlSize = NSControlSizeLarge;
    field.font = [NSFont systemFontOfSize:14];
    field.accessibilityLabel = label;
    field.allowsEditingTextAttributes = NO;
    [view addSubview:field];
    return field;
}

// Called on a blocking worker, with a live cancellation flag until this returns.
int ngertiin_login_prompt(const char *url, bool code, bool idLang,
                          void *flag, bool (*cancelled)(void *),
                          char *user, size_t userSize, char *password, size_t passwordSize) {
    __block int outcome = 0;
    dispatch_sync(dispatch_get_main_queue(), ^{
        @autoreleasepool {
            if (cancelled(flag) || NSApp.modalWindow) return;
            NSAlert *alert = [NSAlert new];
            alert.messageText = code ? (idLang ? @"Verifikasi login" : @"Verify sign-in")
                                     : (idLang ? @"Simpan di Keychain Mac" : @"Save in Mac Keychain");
            NSString *note = code
                ? (idLang ? @"Kode hanya dikirim ke situs ini satu kali." : @"The code goes directly to this site once.")
                : (idLang ? @"Kedua kolom disamarkan. Setiap login perlu izin Anda." : @"Both fields are masked. Each sign-in needs your approval.");
            alert.alertStyle = NSAlertStyleInformational;
            alert.informativeText = [NSString stringWithFormat:@"%s\n\n%@", url, note];
            NSView *panel = [[NSView alloc] initWithFrame:NSMakeRect(0, 0, 340, code ? 64 : 134)];
            NSSecureTextField *first = code ? nil : input(panel, 74, idLang ? @"Nama pengguna atau email" : @"Username or email");
            NSSecureTextField *second = input(panel, 4, code ? (idLang ? @"Kode verifikasi" : @"Verification code")
                                                              : (idLang ? @"Kata sandi" : @"Password"));
            alert.accessoryView = panel;
            [alert addButtonWithTitle:code ? (idLang ? @"Verifikasi" : @"Verify") : (idLang ? @"Simpan" : @"Save")];
            [alert addButtonWithTitle:idLang ? @"Batal" : @"Cancel"];
            alert.window.initialFirstResponder = first ?: second;
            if (first) first.nextKeyView = second;
            NSTimer *timer = [NSTimer timerWithTimeInterval:0.15 repeats:YES block:^(NSTimer * __unused timer) {
                if (cancelled(flag) && NSApp.modalWindow == alert.window) [NSApp abortModal];
            }];
            [NSRunLoop.currentRunLoop addTimer:timer forMode:NSModalPanelRunLoopMode];
            // Bound secure keyboard input to this modal. Losing foreground
            // ownership cancels it instead of leaving a credential prompt open.
            NSNotificationCenter *center = NSNotificationCenter.defaultCenter;
            id observer = [center addObserverForName:NSApplicationWillResignActiveNotification
                object:NSApp queue:nil usingBlock:^(NSNotification * __unused event) {
                    if (NSApp.modalWindow == alert.window) [NSApp abortModal];
                }];
            NSModalResponse result = NSModalResponseAbort;
            if (EnableSecureEventInput() == noErr) {
                @try {
                    result = [alert runModal];
                } @finally {
                    DisableSecureEventInput();
                }
            } else {
                outcome = -1;
            }
            [center removeObserver:observer];
            [timer invalidate];
            if (result == NSAlertFirstButtonReturn && !cancelled(flag)) {
                NSString *u = first.stringValue;
                NSString *p = second.stringValue;
                BOOL valid = p.length && (code || (u.length && [u getCString:user maxLength:userSize encoding:NSUTF8StringEncoding]))
                    && [p getCString:password maxLength:passwordSize encoding:NSUTF8StringEncoding];
                outcome = valid ? 1 : -1;
            }
            [alert.window endEditingFor:nil];
            first.stringValue = @"";
            second.stringValue = @"";
            [alert.window orderOut:nil];
        }
    });
    return outcome;
}

// SecItemAdd is atomic across processes. A lost acknowledgement cannot
// cause another process to submit the same operation again.
int ngertiin_login_reserve(const char *service, const char *account) {
    @autoreleasepool {
        NSData *unknown = [@"{\"status\":\"unknown\"}" dataUsingEncoding:NSUTF8StringEncoding];
        NSDictionary *query = @{
            (__bridge id)kSecClass: (__bridge id)kSecClassGenericPassword,
            (__bridge id)kSecAttrService: [NSString stringWithUTF8String:service],
            (__bridge id)kSecAttrAccount: [NSString stringWithUTF8String:account],
            (__bridge id)kSecValueData: unknown,
        };
        OSStatus result = SecItemAdd((__bridge CFDictionaryRef)query, NULL);
        return result == errSecSuccess ? 1 : result == errSecDuplicateItem ? 0 : -1;
    }
}

// Attributes only. Checking for a missing item must never decrypt a password.
int ngertiin_login_present(const char *service, const char *account) {
    @autoreleasepool {
        LAContext *context = [LAContext new];
        context.interactionNotAllowed = YES;
        NSDictionary *query = @{
            (__bridge id)kSecClass: (__bridge id)kSecClassGenericPassword,
            (__bridge id)kSecAttrService: [NSString stringWithUTF8String:service],
            (__bridge id)kSecAttrAccount: [NSString stringWithUTF8String:account],
            (__bridge id)kSecReturnAttributes: @YES,
            (__bridge id)kSecUseAuthenticationContext: context,
        };
        CFTypeRef attributes = NULL;
        OSStatus result = SecItemCopyMatching((__bridge CFDictionaryRef)query, &attributes);
        if (attributes) CFRelease(attributes);
        return result == errSecSuccess ? 1 : result == errSecItemNotFound ? 0 : -1;
    }
}
