// Standalone AppKit probe. Instantiate the actual controls, replacing only the
// blocking presentation so no prompt is ever shown and no user input is read.
#import <AppKit/AppKit.h>
#import <LocalAuthentication/LocalAuthentication.h>
#import <Security/Security.h>
#include <assert.h>

@interface ProbeAlert : NSAlert
@end
@interface ProbeAuth : LAContext
@end
#define LAContext ProbeAuth
#define NSAlert ProbeAlert
#import "../../../../packages/desktop-core/src/website/prompt.m"
#undef NSAlert
#undef LAContext

enum Scenario { Login, Verify, Deny, Revoked, Invalid };
static enum Scenario scenario;
static bool cancelled;
static NSString *userValue, *secretValue;
static NSMutableArray<NSSecureTextField *> *fields;

@implementation ProbeAuth
- (void)evaluatePolicy:(LAPolicy)policy localizedReason:(NSString *)reason
                 reply:(void (^)(BOOL, NSError *))reply {
    assert(policy == LAPolicyDeviceOwnerAuthentication);
    assert(self.touchIDAuthenticationAllowableReuseDuration == 0);
    assert([reason containsString:@"https://portal.invalid/login"]);
    if (scenario == Revoked) {
        cancelled = true;
        return;
    }
    reply(scenario == Login, nil);
}
@end

@implementation ProbeAlert
- (NSModalResponse)runModal {
    assert(NSThread.isMainThread);
    assert(IsSecureEventInputEnabled());
    assert(!self.window.visible);
    assert([self.informativeText containsString:@"https://portal.invalid/login"]);
    BOOL verify = scenario == Verify;
    assert([self.messageText isEqualToString:verify ? @"Verifikasi login" : @"Save in Mac Keychain"]);
    fields = [NSMutableArray array];
    for (NSView *view in self.accessoryView.subviews) {
        if ([view isKindOfClass:NSSecureTextField.class]) {
            [fields addObject:(NSSecureTextField *)view];
        } else {
            assert([view isKindOfClass:NSTextField.class] && ![(NSTextField *)view isEditable]);
        }
    }
    assert(fields.count == (verify ? 1 : 2));
    if (!verify) fields.firstObject.stringValue = userValue;
    if (scenario != Invalid) fields.lastObject.stringValue = secretValue;
    for (NSSecureTextField *field in fields) {
        assert([field.cell isKindOfClass:NSSecureTextFieldCell.class]);
        assert(field.accessibilityValue == nil);
        NSEvent *click = [NSEvent mouseEventWithType:NSEventTypeRightMouseDown location:NSZeroPoint
            modifierFlags:0 timestamp:0 windowNumber:0 context:nil eventNumber:1 clickCount:1 pressure:0];
        assert([field menuForEvent:click] == nil);
        for (NSString *key in @[@"c", @"v", @"x", @"z"]) {
            NSEvent *event = [NSEvent keyEventWithType:NSEventTypeKeyDown location:NSZeroPoint
                modifierFlags:NSEventModifierFlagCommand timestamp:0 windowNumber:0 context:nil
                characters:key charactersIgnoringModifiers:key isARepeat:NO keyCode:0];
            assert([field performKeyEquivalent:event]);
        }
    }
    if (scenario == Revoked) cancelled = true;
    return scenario == Deny ? NSAlertSecondButtonReturn : NSAlertFirstButtonReturn;
}
@end

static bool isCancelled(void *flag) {
    return *(bool *)flag;
}

int main(void) {
    @autoreleasepool {
        [NSApplication sharedApplication];
        [NSApp setActivationPolicy:NSApplicationActivationPolicyProhibited];
        __block bool done = false;
        dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0), ^{
            @autoreleasepool {
                for (scenario = Login; scenario <= Invalid; scenario++) {
                    cancelled = false;
                    int approved = ngertiin_confirm_login("https://portal.invalid/login",
                        scenario == Verify, &cancelled, isCancelled);
                    assert(approved == (scenario == Login));
                    userValue = NSUUID.UUID.UUIDString;
                    secretValue = NSUUID.UUID.UUIDString;
                    cancelled = false;
                    char user[513] = {0}, password[4097] = {0};
                    int result = ngertiin_login_prompt(
                        "https://portal.invalid/login", scenario == Verify, scenario == Verify,
                        &cancelled, isCancelled, user, sizeof user, password, sizeof password);
                    if (scenario == Login || scenario == Verify) {
                        assert(result == 1);
                        assert(strcmp(user, scenario == Login ? userValue.UTF8String : "") == 0);
                        assert(strcmp(password, secretValue.UTF8String) == 0);
                    } else {
                        assert(result == (scenario == Invalid ? -1 : 0));
                        assert(!user[0] && !password[0]);
                    }
                    dispatch_sync(dispatch_get_main_queue(), ^{
                        assert(fields.count > 0);
                        for (NSSecureTextField *field in fields) assert(!field.stringValue.length);
                        fields = nil;
                    });
                }
                dispatch_async(dispatch_get_main_queue(), ^{ done = true; });
            }
        });
        NSDate *deadline = [NSDate dateWithTimeIntervalSinceNow:15];
        while (!done && deadline.timeIntervalSinceNow > 0) {
            CFRunLoopRunInMode(kCFRunLoopDefaultMode, 0.05, true);
        }
        assert(done);
        puts("PASS native fields, masked input, verification, cancellation and clearing");
    }
    return 0;
}
