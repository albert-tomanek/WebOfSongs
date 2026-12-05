// Run with: /opt/node-v14.15.2-linux-x64/bin/node /opt/node-v14.15.2-linux-x64/lib/node_modules/npm/bin/npm-cli.js start
// Add users under Settings->User Management [https://developer.spotify.com/dashboard/1d3d80974a3c4a3a99b6f25c4e7483aa/users]

import React from 'react';
import DraggableList from 'react-draggable-list';

// https://cnpmjs.org/package/@types/spotify-web-playback-sdk
import SpotifyWebApi from 'spotify-web-api-js';

import {event as currentEvent} from 'd3-selection';
import './App.css';


/* UI Elements */
import {
    GraphLink as D3GraphLink,
    GraphData as D3GraphData,
} from "react-d3-graph";

import { AuthButtonSpotify } from './AuthButtonSpotify';
import { on_spotify_login } from './SpotifyTracks';
import { WOSGraph, WOSGraphData, WOSGraphNode, WOSGraphLink } from './WOSGraph';
import { NodePanel, OrderingElt } from './NodePanel';
import { WOSNode, fetch_track_meta, parse_id, get_node, get_node_links, get_link, get_link_index_on, set_link_index_on, get_neigbour_id } from './Node';

import Plus from './plus.svg';
import Bomb from './bomb.svg';
import LoadIcon from './load.svg';
import SaveIcon from './save.svg';

/* App */

interface AppProps {
	user_name?: string | undefined;
}

interface AppState {
    selected_id: string | null;
    playing_id: string | null;
    data: WOSGraphData;
    spotify_logged_in: boolean;    // Mirrors App.spotify.getAccessToken() so that logging in triggers a re-render
}

export class App extends React.Component<AppProps, AppState> {
    static spotify = new SpotifyWebApi();

    save_file_id: string|null;  // The ID of the file we're saving to in Google Drive. It's not in State because changing this does not require a re-render from React's side.

    constructor(props: AppProps) {
		super(props);

        // Google drive stuff
        this.setup_atexit_code();
        this.save_file_id = null;

		this.state = {
            selected_id: null,
            playing_id: null,
            data: { nodes: [], links: [] },
            spotify_logged_in: false,
		};
	}

    componentDidMount() {
    }

	render() {
		return (
			<div style={{display: "flex", flexDirection: "column", height: "100%"}}>
	            <div style={{display: "flex", flexDirection: "row", flexGrow: 1}}>
	    			<div id="ordering-panel">
                        <div style={{display: "flex", flexDirection: "column", alignItems: "stretch", height: "100%"}}>
                            { this.state.selected_id ?
                                <NodePanel
                                    data={this.state.data}
                                    selected_id={this.state.selected_id}
                                    playing_id={this.state.playing_id}

                                    cb_change_sentimental={(sen) => { this.setState((old_state) => {
                                        var data = old_state.data;
                                        get_node(data, this.state.selected_id!)!.sentimental = sen;
                                        return { data: data };
                                    }); }}
                                    cb_reorder={this.on_links_reorder.bind(this)}
                                    cb_delete_link={this.on_delete_link.bind(this)}
                                    cb_play_node={this.on_play_node.bind(this)}
                                />
                                :
                                <div style={{flexGrow: 1}} />
                            }

                            <div id="now-playing" style={{padding: "16px"}}>
                                <>
                                    { this.state.playing_id &&
                                        <>
                                            <div style={{paddingBottom: "16px"}}>Now playing:</div>
                                            <OrderingElt
                                                node={{id: this.state.playing_id, x:0,y:0}}
                                                index={1}
                                                shadow={1}
                                                action_hide_unless_hover={false}
                                                action_icon_src={Plus}
                                                action_callback={() => {this.link_to_current();}}
                                                is_focused={false}
                                                is_playing={true}
                                            />
                                        </>
                                    }
                                    { (!this.state.playing_id && this.state.spotify_logged_in) &&
                                        <i>Play a song in Spotify to add it to the graph.</i>
                                    }
                                    { (!this.state.playing_id && !this.state.spotify_logged_in) &&
                                        <i><AuthButtonSpotify on_aquire_token={this.on_spotify_login.bind(this)}/> to see playing songs.</i>
                                    }
                                </>
                            </div>
                        </div>
                    </div>
                    <WOSGraph id="song-graph"
                        data={this.state.data}
                        selected_id={this.state.selected_id}
                        playing_id={this.state.playing_id}
                        cb_focus_node={(id: string|null) => {this.setState((state, props) => ({selected_id: id}))}}      // https://medium.com/ableneo/react-setstate-does-not-immediately-update-the-state-84dbd26f67d5
                        cb_play_node={this.on_play_node.bind(this)}
                        cb_add_node={this.add_node.bind(this)}
                    />
	            </div>
                <input
                    type="file"
                    id="fileInput"
                    accept=".json"
                    style={{ display: 'none' }}
                    onChange={() => this.on_load_file_submit()}
                />
                <div style={{position: "absolute", right: "12px", bottom: "12px", display: "flex", flexDirection: "column", gap: "8.5px"}}>
                    <div className="button" onClick={() => document.getElementById('fileInput')?.click()} style={{display: "flex", flexDirection: "row"}}>
                        <img src={LoadIcon} style={{width: "20px", height: "20px"}}/>
                        <b>Load</b>
                    </div>
                    { (this.state.data.nodes.length == 0) ? null : (
                        <a className="button" onClick={() => {this.on_save_button_click()}} style={{display: "flex", flexDirection: "row"}}>
                            <img src={SaveIcon} style={{width: "20px", height: "20px"}}/>
                            <b>Save</b>
                        </a>
                    )}
                </div>
			</div>
		);
	}

    /* Account callbacks */

    on_spotify_login(access_token: string)
    {
        var already_logged_in = App.spotify.getAccessToken() != null;
        App.spotify.setAccessToken(access_token);
        if (already_logged_in) return;  // Just a refreshed token; the polling is already running.

        this.setState({spotify_logged_in: true});
        on_spotify_login();     // Lets the queued track requests go ahead

        this.sync_currently_playing();
        setInterval(() => this.sync_currently_playing(), 4000);
    }

    sync_currently_playing() {
        App.spotify.getMyCurrentPlaybackState().then(state => {
            // console.log(state.is_playing, this.state.playing_id)
            if (state.is_playing == false)
            {
                if (this.state.playing_id != null && parse_id(this.state.playing_id)!.platform === "spotify")
                {
                    console.log('Stopped playing');
                    this.setState({
                        playing_id: null
                    });
                }
            }
            else if (!state.item) {
                // Whaat? return;
            }
            else if (state.item!.uri != this.state.playing_id)
            {
                console.log('Next song');
                this.setState({
                    playing_id: null    // FIXME: I don't know why you have to make it null first in order to trigger a re-render.
                }, () => {
                    this.setState({
                        playing_id: state.item!.uri
                    });
                });
            }
            else {
                // console.log('(nothing changed)');
                // Nothing's changed.
            }
        });
    }

    /* UI callbacks */

    on_play_node(id: string) {
        const { platform, id: native_id } = parse_id(id);

        if (platform === "spotify") {
            fetch_track_meta(id)?.then((track) => {
                App.spotify.play({
                    context_uri: track.album_uri!,
                    offset: {
                        position: track.track_number! - 1,  // There was an off-by-one error for some reason. Weird since we're getting the infex from anfd feeding it back to the same API.
                    }
                }).then(() => {
                    console.log('submitted play')
                    this.sync_currently_playing();
                })
            });
        }
        else if (platform === "youtube") {
            this.setState({
                playing_id: id
            });
            openPopupAndWait("https://youtu.be/" + native_id, "Player");
        }
    }

    link_to_current() {
        /* Link the currently playing song to the currently selected song */

        if (this.state.playing_id) {
            if (this.state.selected_id)
            {
                /* Create the new link */
                this.setState((old_state) => {
                    var old_data = old_state.data;
                    var new_nodes, new_links;

                    /* Create the node if it doesn't exist */
                    if (!get_node(old_data, this.state.playing_id!)) {
                        var selected = get_node(old_data, this.state.selected_id!)!;

                        new_nodes = old_data.nodes.concat([{id: this.state.playing_id!, x: selected.x + 20, y: selected.y + 20}]);
                    }
                    else {
                        new_nodes = old_data.nodes
                    }

                    /* Create the link if it doesn't exist */
                    if (!get_link(old_data, old_state.selected_id!, old_state.playing_id!)) {
                        var src_links = get_node_links(old_data, old_state.selected_id!).length;
                        var dst_links = get_node_links(old_data, old_state.playing_id!).length;

                        new_links = old_data.links.concat([{
                            source: this.state.selected_id!,
                            target: this.state.playing_id!,
                            index_src: src_links + 1,       // Make it the weakest link on both ends
                            index_dst: dst_links + 1,
                            ctime: (new Date()).getTime(),
                        }]);
                    }
                    else {
                        new_links = old_data.links;
                    }

                    var new_data = {
                        nodes: new_nodes,
                        links: new_links,
                    }

                    /* Recompute the colours of the links */
                    App.recompute_link_color(new_data, this.state.selected_id!);

                    return {
                        data: new_data,
                    };
                });
            }
            else
            {
                /* If there's no selected node to link to then add it to the graph at least */
                this.add_node({id: this.state.playing_id!, x: 0, y: 0});
            }
        }
    }

    add_node(new_node: WOSGraphNode) {
        this.setState(old_state => {
            return {
                data: {
                    nodes: old_state.data.nodes.concat([new_node]),
                    links: old_state.data.links
                }
            };
        });
    }

    on_links_reorder(target_ids: string[])
    {
        this.setState((old_state) => {
            var data = old_state.data;

            target_ids.forEach((target_id, i) => {
                set_link_index_on(data, target_id, old_state.selected_id!, i);
            });

            App.recompute_link_color(data, old_state.selected_id!);

            return { data: data };
        });
    }

    on_delete_link(id_from: string, id_to: string) {
        this.setState((old_state) => {
            var new_links = Array.from(old_state.data.links);
            var new_nodes = Array.from(old_state.data.nodes);

            {
                /* Find the index of the link and remove it */
                var index = new_links.findIndex((link: WOSGraphLink) => (link.source === id_from) && (link.target === id_to))!;
                new_links.splice(index, 1);
            }

            return {
                data: {
                    nodes: new_nodes,
                    links: new_links,
                }
            };
        }, () => {
            /* Remove either node if it doesn't have any more links connected to it. */
            if (get_node_links(this.state.data, id_from).length == 0) {
                this.on_delete_node(id_from);
            }
            if (get_node_links(this.state.data, id_to).length == 0) {
                this.on_delete_node(id_to);
            }
        });
    }

    on_delete_node(node_id: string) {
        this.setState((old_state) => {
            var new_links = Array.from(old_state.data.links);
            var new_nodes = Array.from(old_state.data.nodes);

            {
                /* Remove the node */
                var index = new_nodes.findIndex((node: WOSGraphNode) => (node.id == node_id))!;
                new_nodes.splice(index, 1);

                /* Remove any links leading to/from it */
                for (var link of get_node_links(old_state.data, node_id)) {
                    var index = new_links.indexOf(link);
                    new_links.splice(index, 1);
                }
            }

            return {
                selected_id: null,
                data: {
                    nodes: new_nodes,
                    links: new_links,
                }
            };
        });
    }

    static link_colour(frac: number): string {
        // `frac` is the [0-1] placement of the link out of the total number of links

        var MAX = 0.85;
        frac = Math.sqrt(frac) * MAX;

        return `hsl(0, 0%, ${frac*100}%)`;
    }

    static recompute_link_color(/*out*/ data: WOSGraphData, node_id: string) {
        var links: WOSGraphLink[] = get_node_links(data, node_id)
        .sort((link_a, link_b) => get_link_index_on(link_a, node_id) - get_link_index_on(link_b, node_id));

        links.forEach((link, i) => {
            // Apply a functiuon so that all but the first link seem *almost* equally weak.

            var link_frac_here  = i / (links.length);
            var link_frac_there = get_link_index_on(link, get_neigbour_id(link, node_id)!) / (get_node_links(data, get_neigbour_id(link, node_id)!).length);

            // Although actually the colour needs to represent the link's priority on *both* the songs it connects, so we average between the two fractions.
            link.color = App.link_colour((link_frac_here + link_frac_there) / 2);
        });
    }

    /* Saving the graph */
    setup_atexit_code(): void {
        window.addEventListener('beforeunload', e => {
            /* Cancel the event */
            e.preventDefault(); // If you prevent default behavior in Mozilla Firefox prompt will always be shown
            e.returnValue = ''; // Chrome requires returnValue to be set

            if (App.spotify.getAccessToken()) {     // Only save the grah if we actually managed to log in
                this.save_graph();
            }
        });
    }

    save_graph(): string {
        var output: WOSGraphData = {
            nodes: this.state.data.nodes,
            links: App.keep_properties(this.state.data.links as any, ['source', 'index_src', 'target', 'index_dst', 'ctime']) as [WOSGraphLink],
        }

        return JSON.stringify(output);
    }

    on_save_button_click(): void {
        // https://stackoverflow.com/a/48968694/6130358

        let blob = new Blob([this.save_graph()]);

        const a = document.createElement('a');
        document.body.appendChild(a);
        const url = window.URL.createObjectURL(blob);
        a.href = url;
        a.download = "web_" + (new Date).toISOString().substring(0, 19).replaceAll('-','').replaceAll(':','').replaceAll('T','_') + '.json';
        a.click();
        setTimeout(() => {
          window.URL.revokeObjectURL(url);
          document.body.removeChild(a);
        }, 0);
    }

    static keep_properties(list: any[], propnames: string[]): any[] {
        return list.map((item: {[index: string]:any}) => {
            // https://stackoverflow.com/questions/38750705/filter-object-properties-by-key-in-es6#38750895
            return Object.keys(item)
                .filter(key => propnames.includes(key))
                .reduce((obj: {[index: string]:any}, key: string) => {
                    obj[key] = item[key];
                    return obj;
                }, {});
        });
    }

    on_load_file_submit(): void {
        // @ts-ignore: Object is possibly 'null'.
        let file = (document.getElementById('fileInput') as HTMLInputElement).files[0];
        let reader = new FileReader();
        reader.onload = (evt) => {
            // @ts-ignore: Object is possibly 'null'.
            this.load_graph(evt.target.result);
        };
        reader.readAsText(file);
    }

    load_graph(data: string): void {
        console.log('Loading graph');

        try {
            var json: any = JSON.parse(data);
            if (json.nodes != undefined && json.links != undefined)
            {
                /* Merge the loaded data into whatever is already there (probably nothing) */
                this.setState(state => {
                    return {
                        data: {
                            nodes: state.data.nodes.concat(json.nodes),
                            links: state.data.links.concat(json.links),
                        }
                    }
                });

                /* Compute the link colours for each link */
                this.setState(state => {
                    var data = state.data;
                    data.nodes.forEach(node => {
                        App.recompute_link_color(data, node.id);
                    });

                    return { data: data };
                });
            }
        }
        catch (e) {
            alert("Error loading graph from JSON: " + (e as Error).message);
        }
    }
}

export default App;

/* API stuff */
declare global {    // We need to declare this 'static' variable as part of the Window class in order to be able to use it.
    interface Window {
        _swpsdk_loaded?: boolean;
    }
}

// function adapted from: https://github.com/gilbarbara/react-spotify-web-playback/blob/c3fcf5022dad4b13c15363b5632a14b7b4ece9ce/src/utils.ts#L49
function loadSpotifyPlaybackAPI(): Promise<any> {
    // Safe to be called multiple times.
    return new Promise<void>((resolve, reject) => {
        const scriptTag = document.getElementById('spotify-player');

        if (!window._swpsdk_loaded) {
            const script = document.createElement('script');

            script.id = 'spotify-player';
            script.type = 'text/javascript';
            script.async = false;
            script.defer = true;
            script.src = 'https://sdk.scdn.co/spotify-player.js';
            // script.onload = () => resolve(); // Too early. Spotify attaches its own hook to `window`.
            script.onerror = (error: any) => reject(new Error(`loadScript: ${error.message}`));

            window.onSpotifyWebPlaybackSDKReady = () => {
                window._swpsdk_loaded = true;
                resolve();
            };

            document.head.appendChild(script);
        } else {
            // `window.onSpotifyWebPlaybackSDKReady` must have already been invoked.

            resolve();
        }
    });
}

function openPopupAndWait(url: string, name: string, features = "width=500,height=400"): Promise<void> {
    return new Promise((resolve, reject) => {
        const popup = window.open(url, name + new Date(), features);

        if (!popup) {
            reject(new Error("Popup blocked or failed to open."));
            return;
        }

        console.log(popup.closed)

        const timer = window.setInterval(() => {
            if (popup.closed) {
                window.clearInterval(timer);
                resolve();
            }
        }, 300);
    });
}