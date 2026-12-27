# First opens beside the runner work: the Statistics dialog, the Customize
# screen and its character figures, and the first Lessons swipe.
include Makefile
PRACTICE_OPENS_TEST ?= /tmp/practice-first-opens-native
PRACTICE_ROOT := ../../waozi/practice
$(PRACTICE_OPENS_TEST): $(filter-out src/zx/main.c,$(ZX_RUN_SRCS)) $(ZX_UI_HOST) $(ZX_HEADERS) $(ZX_RUN_HEADERS) $(ZX_VIEW_HEADERS) Makefile $(PRACTICE_ROOT)/tests/first-opens-native.c $(PRACTICE_ROOT)/tests/figure-frame-helpers.h
	$(CC) $(ZX_VIEW_FLAGS) $(ZX_RUN_FLAGS) -Wl,--export-dynamic -Wl,--wrap=zx_ui_tree_build -Wl,--wrap=platform_redraw -Wl,--wrap=zx_ui_scene3d_frame -Isrc -o $@ $(filter %.c,$^) $(ZX_VIEW_LIBS)
