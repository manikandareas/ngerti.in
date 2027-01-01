// Only the compositor-granted remote and node reach pipewiresrc. Keep a
// single sample, with CPU-readable pixels and explicit video row strides.
#include <gst/app/gstappsink.h>
#include <gst/video/video.h>
#include <stdint.h>
#include <string.h>

typedef struct {
    GstElement *pipeline;
    GstAppSink *sink;
    GstCaps *caps;
    GstBus *bus;
    GstVideoInfo info;
} DisplayPipe;

int ng_pw_available(void) {
    if (!gst_init_check(NULL, NULL, NULL)) return FALSE;
    const char *required[] = {"pipewiresrc", "videoconvert", "appsink"};
    for (unsigned i = 0; i < G_N_ELEMENTS(required); ++i) {
        GstElementFactory *factory = gst_element_factory_find(required[i]);
        if (!factory) return FALSE;
        gst_object_unref(factory);
    }
    return TRUE;
}

void ng_pw_close(DisplayPipe *p) {
    if (!p) return;
    gst_element_set_state(p->pipeline, GST_STATE_NULL);
    if (p->caps) gst_caps_unref(p->caps);
    gst_object_unref(p->bus);
    gst_object_unref(p->sink);
    gst_object_unref(p->pipeline);
    g_free(p);
}

static DisplayPipe *ng_pw_start(GstElement *pipeline) {
    DisplayPipe *p = g_new0(DisplayPipe, 1);
    p->pipeline = pipeline;
    p->sink = GST_APP_SINK(gst_bin_get_by_name(GST_BIN(pipeline), "sink"));
    p->bus = gst_element_get_bus(pipeline);
    if (gst_element_set_state(pipeline, GST_STATE_PLAYING) == GST_STATE_CHANGE_FAILURE) {
        ng_pw_close(p);
        return NULL;
    }
    return p;
}

DisplayPipe *ng_pw_open(int fd, uint32_t node) {
    if (fd < 0 || node == 0 || node == UINT32_MAX || !ng_pw_available()) return NULL;
    GError *error = NULL;
    GstElement *pipeline = gst_parse_launch(
        "pipewiresrc name=source ! videoconvert ! video/x-raw,format=BGRx ! "
        "appsink name=sink max-buffers=1 drop=true sync=false enable-last-sample=false",
        &error);
    if (error || !pipeline) {
        g_clear_error(&error);
        if (pipeline) gst_object_unref(pipeline);
        return NULL;
    }
    GstElement *source = gst_bin_get_by_name(GST_BIN(pipeline), "source");
    gchar *path = g_strdup_printf("%u", node);
    g_object_set(source, "fd", fd, "path", path, NULL);
    gst_object_unref(source);
    g_free(path);
    return ng_pw_start(pipeline);
}

// Refuse input on a renegotiated source even before another frame arrives.
int ng_pw_current(DisplayPipe *p) {
    GstMessage *failed = gst_bus_pop_filtered(p->bus, GST_MESSAGE_ERROR | GST_MESSAGE_EOS);
    if (failed) { gst_message_unref(failed); return FALSE; }
    if (!p->caps) return FALSE;
    GstPad *pad = gst_element_get_static_pad(GST_ELEMENT(p->sink), "sink");
    GstCaps *caps = gst_pad_get_current_caps(pad);
    gst_object_unref(pad);
    if (!caps) return FALSE;
    gboolean same = gst_caps_is_equal(caps, p->caps);
    gst_caps_unref(caps);
    return same;
}

// Return a single owned, tightly packed image. A timeout after the first
// sample is normal on an idle monitor. Any negotiation change ends sharing.
int ng_pw_read(DisplayPipe *p, uint8_t **pixels, int *width, int *height) {
    GstSample *sample = gst_app_sink_try_pull_sample(p->sink,
        p->caps ? 10 * GST_MSECOND : 6 * GST_SECOND);
    if (!sample) {
        return p->caps && !gst_app_sink_is_eos(p->sink) && ng_pw_current(p) ? 0 : -1;
    }
    GstCaps *caps = gst_sample_get_caps(sample);
    if (!caps) goto invalid;
    if (!p->caps) {
        if (!gst_video_info_from_caps(&p->info, caps)) goto invalid;
        p->caps = gst_caps_ref(caps);
    }
    if (!gst_caps_is_equal(caps, p->caps) || !ng_pw_current(p) ||
        GST_VIDEO_INFO_FORMAT(&p->info) != GST_VIDEO_FORMAT_BGRx) goto invalid;
    int w = GST_VIDEO_INFO_WIDTH(&p->info), h = GST_VIDEO_INFO_HEIGHT(&p->info);
    if (w <= 0 || h <= 0 || w > 16384 || h > 16384 || w*h > 40000000) goto invalid;
    GstVideoFrame frame;
    if (!gst_video_frame_map(&frame, &p->info, gst_sample_get_buffer(sample), GST_MAP_READ))
        goto invalid;
    int stride = GST_VIDEO_FRAME_PLANE_STRIDE(&frame, 0);
    const uint8_t *data = GST_VIDEO_FRAME_PLANE_DATA(&frame, 0);
    if (!data || stride < w*4) {
        gst_video_frame_unmap(&frame);
        goto invalid;
    }
    *pixels = g_malloc((gsize)w*h*4);
    *width = w;
    *height = h;
    for (int y = 0; y < h; ++y)
        memcpy(*pixels + (gsize)y*w*4, data + (gsize)y*stride, (gsize)w*4);
    gst_video_frame_unmap(&frame);
    gst_sample_unref(sample);
    return 1;
invalid:
    gst_sample_unref(sample);
    return -1;
}

void ng_pw_free(uint8_t *pixels) { g_free(pixels); }
