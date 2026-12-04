// `as boolean` stands for the widening Nuxt applies when it infers the type of
// `appearance: false`; without it the plain literal would hide the problem.
export default defineAppConfig({
  appearance: false as boolean,
});
