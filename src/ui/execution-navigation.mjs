import { eventTime } from "./execution-format.mjs";

export function createExecutionNavigation(onJump) {
  let closeReferenceMenu;

  function renderNavigation(event, summary) {
    const navigation = document.createElement("span");

    navigation.className = "execution-navigation";
    function dropdown(label, links, format) {
      if (!links.length) {
        return;
      }

      const wrapper = document.createElement("span");

      wrapper.className = "execution-reference-menu";
      const toggle = document.createElement("button");

      toggle.type = "button";
      toggle.className = "execution-reference-toggle";
      toggle.textContent = label + " (" + links.length + ") ▾";
      toggle.setAttribute("aria-expanded", "false");
      const menu = document.createElement("span");

      menu.className = "execution-reference-popup";
      menu.hidden = true;
      const close = () => {
        menu.hidden = true;
        toggle.setAttribute("aria-expanded", "false");

        if (closeReferenceMenu === close) {
          closeReferenceMenu = undefined;
        }
      };

      toggle.onclick = (e) => {
        e?.preventDefault?.();
        e?.stopPropagation?.();

        if (!menu.hidden) {
          close();

          return;
        }

        closeReferenceMenu?.();
        menu.hidden = false;
        closeReferenceMenu = close;
        toggle.setAttribute("aria-expanded", "true");
      };
      wrapper.onkeydown = (e) => {
        if (e.key === "Escape") {
          close();
          toggle.focus?.();
          e.stopPropagation?.();
        }
      };
      wrapper.onfocusout = (e) => {
        if (!wrapper.contains?.(e.relatedTarget)) {
          close();
        }
      };

      for (const reference of links) {
        const jump = document.createElement("button");

        jump.type = "button";
        jump.textContent = format(reference);
        jump.onclick = (e) => {
          e?.preventDefault?.();
          e?.stopPropagation?.();
          close();
          onJump(reference.eventId);
        };
        menu.append(jump);
      }

      wrapper.append(toggle, menu);
      navigation.append(wrapper);
    }
    dropdown("↗ Outgoing", event.processReferences ?? [], (ref) => "Process #" + ref.processId);
    dropdown("↙ Incoming", event.processBackReferences ?? [], (ref) => {
      const time = eventTime(ref.timestamp);

      return "Script · " + [time.minute, time.second].filter(Boolean).join(" · ");
    });

    if (navigation.children.length) {
      summary.append(navigation);
    }
  }

  return { renderNavigation, close: () => closeReferenceMenu?.() };
}
