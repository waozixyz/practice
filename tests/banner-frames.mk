# Run from the canonical Ziran checkout with -f ../../waozi/practice/tests/banner-frames.mk.
include Makefile
PRACTICE_FRAME_TEST ?= /tmp/practice-banner-frames-native
PRACTICE_ROOT := ../../waozi/practice
$(PRACTICE_FRAME_TEST): $(filter-out src/zx/main.c,$(ZX_RUN_SRCS)) $(ZX_UI_HOST) $(ZX_HEADERS) $(ZX_RUN_HEADERS) $(ZX_VIEW_HEADERS) Makefile $(PRACTICE_ROOT)/tests/banner-frames-native.c
	$(CC) $(ZX_VIEW_FLAGS) $(ZX_RUN_FLAGS) -Wl,--export-dynamic -Isrc -o $@ $(filter %.c,$^) $(ZX_VIEW_LIBS)
