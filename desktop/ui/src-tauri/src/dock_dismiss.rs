use std::{cell::RefCell, ptr::null_mut};
use tauri::{AppHandle, Emitter, Manager};
use windows_sys::Win32::{
    Foundation::{HWND, LPARAM, LRESULT, WPARAM},
    System::LibraryLoader::GetModuleHandleW,
    UI::WindowsAndMessaging::{
        CallNextHookEx, GA_ROOTOWNER, GetAncestor, HC_ACTION, HHOOK, MSLLHOOKSTRUCT,
        SetWindowsHookExW, UnhookWindowsHookEx, WH_MOUSE_LL, WM_LBUTTONUP, WM_RBUTTONUP,
        WindowFromPoint,
    },
};

struct ClickAway {
    hook: HHOOK,
    window: HWND,
    app: AppHandle,
}

impl Drop for ClickAway {
    fn drop(&mut self) {
        unsafe { UnhookWindowsHookEx(self.hook) };
    }
}

thread_local! {
    static CLICK_AWAY: RefCell<Option<ClickAway>> = const { RefCell::new(None) };
}

pub(super) fn set_enabled(app: &AppHandle, enabled: bool) {
    let handle = app.clone();
    let _ = app.run_on_main_thread(move || {
        CLICK_AWAY.with_borrow_mut(|slot| {
            if !enabled {
                *slot = None;
                return;
            }
            let Some(window) = handle
                .get_webview_window("zoom-controls")
                .and_then(|bar| bar.hwnd().ok())
            else {
                return;
            };
            if slot.is_none() {
                let hook = unsafe {
                    SetWindowsHookExW(
                        WH_MOUSE_LL,
                        Some(mouse_event),
                        GetModuleHandleW(null_mut()),
                        0,
                    )
                };
                if !hook.is_null() {
                    *slot = Some(ClickAway {
                        hook,
                        window: window.0 as HWND,
                        app: handle,
                    });
                }
            }
        });
    });
}

unsafe extern "system" fn mouse_event(code: i32, message: WPARAM, data: LPARAM) -> LRESULT {
    if code == HC_ACTION as i32 && matches!(message as u32, WM_LBUTTONUP | WM_RBUTTONUP) {
        // Windows supplies the click location only for this hook invocation.
        let hit = unsafe { WindowFromPoint((*(data as *const MSLLHOOKSTRUCT)).pt) };
        let owner = unsafe { GetAncestor(hit, GA_ROOTOWNER) };
        let _ = CLICK_AWAY.try_with(|slot| {
            if let Ok(slot) = slot.try_borrow()
                && let Some(state) = slot.as_ref()
                && hit != state.window
                && owner != state.window
            {
                let _ = state
                    .app
                    .emit_to("zoom-controls", "meeting-controls-dismiss", ());
            }
        });
    }
    unsafe { CallNextHookEx(null_mut(), code, message, data) }
}
