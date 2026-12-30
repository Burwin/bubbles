// @vitest-environment jsdom
import { afterEach, expect, it } from "vitest";
import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import AddChoreForm from "./AddChoreForm.vue";

let wrapper: VueWrapper | undefined;
afterEach(() => {
  wrapper?.unmount();
  wrapper = undefined;
  document.body.innerHTML = "";
});

async function startSaving() {
  wrapper = mount(AddChoreForm, { attachTo: document.body, props: { saving: false } });
  await flushPromises();
  const dialog = wrapper.find('[data-testid="add-chore-form"]').element as HTMLElement;
  const save = wrapper.find('[data-testid="save-chore"]').element as HTMLButtonElement;
  const disabled = Object.getOwnPropertyDescriptor(HTMLButtonElement.prototype, "disabled")!;
  // jsdom keeps focus on disabled buttons; browsers move it to the body.
  Object.defineProperty(save, "disabled", {
    configurable: true,
    get: () => disabled.get!.call(save),
    set: (value: boolean) => {
      if (value && document.activeElement === save) save.blur();
      disabled.set!.call(save, value);
    },
  });
  save.focus();
  await wrapper.setProps({ saving: true });
  await flushPromises();
  return { w: wrapper, dialog, save };
}

it("keeps focus inside the form while saving", async () => {
  const { w, dialog, save } = await startSaving();
  expect(save.disabled).toBe(true);
  expect(document.activeElement).toBe(dialog);

  document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true }));
  expect(document.activeElement).toBe(w.find('[data-testid="chore-title"]').element);
});

it("returns focus to the save button after a failed save", async () => {
  const { w, save } = await startSaving();
  await w.setProps({ saving: false, error: "The chore could not be saved. Try again." });
  await flushPromises();
  expect(document.activeElement).toBe(save);
  expect(save.disabled).toBe(false);
});

it("does not move focus if the user moved to another field while saving", async () => {
  const { w } = await startSaving();
  const title = w.find('[data-testid="chore-title"]').element as HTMLInputElement;
  title.focus();
  await w.setProps({ saving: false, error: "The chore could not be saved. Try again." });
  await flushPromises();
  expect(document.activeElement).toBe(title);
});
