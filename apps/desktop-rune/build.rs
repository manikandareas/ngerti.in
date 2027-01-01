use std::process::Command;

fn main() {
    for path in [
        "scripts/design.ts",
        "scripts/default-avatars.ts",
        "../web/src/lib/defaultAvatar.ts",
        "../../packages/design-tokens/src/tokens.mjs",
        "../../packages/pixel-avatar",
        "../../bun.lock",
        "../web/src/views/onboarding/Artwork.tsx",
        "../web/src/views/settings/appIcons.json",
        "../web/src/views/cloud/catalogContent.ts",
        "../web/public/app-icons",
        "../web/src/components/agent/panel/icons.tsx",
        "../web/src/components/ui/chatGlyphs.ts",
        "../web/src/components/agent/BotAvatarImage.tsx",
        "../web/src/types/runtime.ts",
        "../web/src/components/secondary-sidebar/PixelOffice.tsx",
        "../web/src/components/secondary-sidebar/OfficeCharacters.tsx",
        "../web/src/components/secondary-sidebar/secondary-sidebar.css",
        "../web/src/lib/avatarPalette.ts",
        "../web/src/styles/transitions-root.css",
        "../web/src/styles/transitions.css",
        "../web/src/styles/navigation.css",
    ] {
        println!("cargo:rerun-if-changed={path}");
    }
    let status = Command::new("bun")
        .args(["--no-env-file", "scripts/design.ts"])
        .status()
        .expect("Bun is required to generate the shared desktop design assets");
    assert!(status.success(), "Could not generate desktop design assets");
}
