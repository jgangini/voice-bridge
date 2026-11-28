use std::{cell::RefCell, ptr::null_mut};
use tauri::AppHandle;
use windows_sys::Win32::{
    Foundation::{LPARAM, LRESULT, WPARAM},
    System::LibraryLoader::GetModuleHandleW,
    UI::{
        Input::KeyboardAndMouse::{
            GetAsyncKeyState, VK_LCONTROL, VK_LWIN, VK_MENU, VK_RCONTROL, VK_RWIN, VK_SHIFT,
        },
        WindowsAndMessaging::{
            CallNextHookEx, HC_ACTION, HHOOK, KBDLLHOOKSTRUCT, LLKHF_UP, SetWindowsHookExW,
            UnhookWindowsHookEx, WH_KEYBOARD_LL,
        },
    },
};

#[derive(Default)]
struct RightControlTap {
    down: bool,
    alone: bool,
}

impl RightControlTap {
    fn key_event(&mut self, right_control: bool, released: bool, other_modifier: bool) -> bool {
        if !right_control {
            if !released {
                self.alone = false;
            }
        } else if released {
            let tapped = self.down && self.alone;
            *self = Self::default();
            return tapped;
        } else if !self.down {
            self.down = true;
            self.alone = !other_modifier;
        }
        false
    }
}

struct Shortcut {
    hook: HHOOK,
    tap: RightControlTap,
    app: AppHandle,
    on_tap: fn(&AppHandle),
}

impl Drop for Shortcut {
    fn drop(&mut self) {
        // The hook is installed and removed on the Tauri event-loop thread.
        unsafe { UnhookWindowsHookEx(self.hook) };
    }
}

thread_local! {
    static SHORTCUT: RefCell<Option<Shortcut>> = const { RefCell::new(None) };
}

pub(super) fn set_enabled(app: &AppHandle, enabled: bool, on_tap: fn(&AppHandle)) {
    let handle = app.clone();
    let _ = app.run_on_main_thread(move || {
        SHORTCUT.with_borrow_mut(|slot| {
            if !enabled {
                *slot = None;
            } else if slot.is_none() {
                let hook = unsafe {
                    SetWindowsHookExW(
                        WH_KEYBOARD_LL,
                        Some(keyboard_event),
                        GetModuleHandleW(std::ptr::null()),
                        0,
                    )
                };
                if !hook.is_null() {
                    *slot = Some(Shortcut {
                        hook,
                        tap: RightControlTap::default(),
                        app: handle,
                        on_tap,
                    });
                }
            }
        });
    });
}

unsafe extern "system" fn keyboard_event(code: i32, message: WPARAM, data: LPARAM) -> LRESULT {
    if code == HC_ACTION as i32 {
        // For HC_ACTION, Windows supplies a valid KBDLLHOOKSTRUCT for this callback.
        let key = unsafe { &*(data as *const KBDLLHOOKSTRUCT) };
        let _ = SHORTCUT.try_with(|slot| {
            if let Ok(mut slot) = slot.try_borrow_mut()
                && let Some(shortcut) = slot.as_mut()
            {
                let right_control = key.vkCode == u32::from(VK_RCONTROL);
                let released = key.flags & LLKHF_UP != 0;
                let other_modifier = right_control
                    && !released
                    && !shortcut.tap.down
                    && [VK_LCONTROL, VK_SHIFT, VK_MENU, VK_LWIN, VK_RWIN]
                        .into_iter()
                        .any(|modifier| unsafe { GetAsyncKeyState(i32::from(modifier)) < 0 });
                if shortcut
                    .tap
                    .key_event(right_control, released, other_modifier)
                {
                    (shortcut.on_tap)(&shortcut.app);
                }
            }
        });
    }
    // Even a recognized tap still reaches Zoom and the rest of the system.
    unsafe { CallNextHookEx(null_mut(), code, message, data) }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_one_toggle_for_a_solitary_right_control_press() {
        let mut tap = RightControlTap::default();
        assert!(!tap.key_event(true, true, false));
        assert!(!tap.key_event(true, false, false));
        assert!(!tap.key_event(true, false, false));
        assert!(tap.key_event(true, true, false));
        assert!(!tap.key_event(true, true, false));
    }

    #[test]
    fn left_control_and_key_combinations_do_not_toggle() {
        let mut tap = RightControlTap::default();
        assert!(!tap.key_event(false, false, false));
        assert!(!tap.key_event(false, true, false));
        assert!(!tap.key_event(true, false, false));
        assert!(!tap.key_event(false, false, false));
        assert!(!tap.key_event(true, true, false));
        assert!(!tap.key_event(true, false, true));
        assert!(!tap.key_event(true, true, false));
    }
}
