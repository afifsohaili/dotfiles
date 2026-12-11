-- Personal Hyprland input overrides.
-- Symlinked to ~/.config/hypr/input.lua; loaded after Omarchy defaults.
--
-- Omarchy's defaults live in /usr/share/omarchy/default/hypr/input.lua. Set
-- only what should differ on every machine.

-- Caps Lock sends Escape. This replaces Omarchy's compose-on-Caps setup, so
-- Shift + Caps Lock no longer starts a compose sequence.
hl.config({
  input = {
    kb_options = "caps:escape",
  },
})
