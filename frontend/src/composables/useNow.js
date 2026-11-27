import { onScopeDispose, shallowRef } from "vue";

// One shared clock for relative times ("5m ago"), ticking every 30 s while used.
const now = shallowRef(new Date());
let timer = null;
let users = 0;

export const useNow = () => {
  users += 1;
  if (!timer) timer = setInterval(() => (now.value = new Date()), 30_000);
  onScopeDispose(() => {
    users -= 1;
    if (!users) {
      clearInterval(timer);
      timer = null;
    }
  });
  return now;
};
