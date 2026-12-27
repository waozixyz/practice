# Run from the canonical SDK; link the actual host and runtime once.
include Makefile
PRACTICE_NORMAL_TEST ?= /tmp/practice-normal-frames-native
PRACTICE_ROOT := ../../waozi/practice
$(PRACTICE_NORMAL_TEST): $(filter-out src/zx/main.c,$(ZX_RUN_SRCS)) $(ZX_UI_HOST) $(ZX_HEADERS) $(ZX_RUN_HEADERS) $(ZX_VIEW_HEADERS) Makefile $(PRACTICE_ROOT)/tests/normal-frames-native.c $(PRACTICE_ROOT)/tests/figure-frame-helpers.h $(PRACTICE_ROOT)/tests/frame-paint.h
	$(CC) $(ZX_VIEW_FLAGS) $(ZX_RUN_FLAGS) -Wl,--export-dynamic -Wl,--wrap=zx_ui_tree_build -Wl,--wrap=platform_redraw -Isrc -o $@ $(filter %.c,$^) $(ZX_VIEW_LIBS)
