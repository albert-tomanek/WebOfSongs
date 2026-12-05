import React from 'react';
import {
    Graph as D3Graph,
    GraphProps as D3GraphProps,
    GraphData as D3GraphData,
    GraphNode as D3GraphNode,
	GraphLink as D3GraphLink,
} from "react-d3-graph";

import { WOSNode, get_node } from './Node';

export interface WOSGraphNode extends D3GraphNode {
    note?: string;
    sentimental?: boolean;
    x: number;  // The d.ts file doesn't include these for some reason but react-d3-graph does accept them
    y: number;
    ctime?: number;
}

export interface WOSGraphLink extends D3GraphLink {
	index_src: number;
    index_dst: number;
    // color: string;
    // is_playlist: bool;
    ctime?: number;
}

export type WOSGraphData = D3GraphData<WOSGraphNode, WOSGraphLink>;

/* Component */

interface WOSGraphProps extends D3GraphProps<WOSGraphNode, D3GraphLink> {
    cb_focus_node: (id: string|null) => void,
    cb_play_node:  (id: string) => void;
    cb_add_node:   (node: WOSGraphNode) => void;

    selected_id: string|null;
    playing_id: string|null;
}

export class WOSGraph extends React.Component<WOSGraphProps, {config: any}> {
    r_container: any;

    constructor(props: WOSGraphProps) {
        super(props);

        this.r_container = React.createRef();
        this.state = {config: {
            width: 200,
            height: 200,
            directed: false,
            staticGraphWithDragAndDrop: true,    // https://github.com/danielcaldas/react-d3-graph/blob/b566a95a205ef65cdef8a6df274d712ef91c3ab3/src/components/graph/Graph.jsx#L516
            nodeHighlightBehavior: true,
            node: {
                color: "lightgreen",
                size: {width: 1950, height: 690},   // pixels x10 for some reason...  https://danielcaldas.github.io/react-d3-graph/docs/#node-size
                highlightStrokeColor: "blue",
                renderLabel: false,
                viewGenerator: (node: WOSGraphNode) => {
                    return React.createElement(WOSNode, {
                        node: node,
                        cb_focus_node: this.props.cb_focus_node,
                        cb_play_node:  this.props.cb_play_node,
                        is_focused: node.id == this.props.selected_id,
                        is_playing: node.id == this.props.playing_id,
                    }, null)
                },
            },
            link: {
                color: "black",
                highlightColor: "lightblue",
                strokeWidth: 4,
            },
        }};
    }

    componentDidMount() {
        // Mrrrrrrh here's the issue you're looking for https://github.com/danielcaldas/react-d3-graph/issues/399
        var resizeObserver = new ResizeObserver((entries) => {
            // this is only ever a single element list of the one parent container we're observing
            for (let entry of entries) {
                if (entry.contentRect) {
                    // console.log(entry.contentRect.width, entry.contentRect.height)

                    this.setState(state => {
                        state.config.width  = "100%";//entry.contentRect.width;
                        state.config.height = "100%";//entry.contentRect.height - 5;     // The D3Graph has a 5px internal padding for some reason??

                        return state;
                    });
                }
            }
        });

        resizeObserver.observe(this.r_container.current);
    }

    on_click_node(id: string) {
        if (this.props.cb_focus_node) {
            this.props.cb_focus_node(id);
        }
    }

    on_click_link(from_id: string, to_id: string) {
        console.log('click link ' + from_id + ',' + to_id);
    }

    on_node_position_change(id: string, x: number, y: number)
    {
        var node = get_node(this.props.data as WOSGraphData, id)!;
        node.x = x;
        node.y = y;
    }

    on_drop_url(e: React.DragEvent<HTMLDivElement>) {
        const types = Array.from(e.dataTransfer?.types ?? []);
        const hasUriType =
            types.includes('text/uri-list') ||
            types.includes('text/x-moz-url') ||
            types.includes('text/plain');

        if (!hasUriType) {
            return;
        }

        e.preventDefault();
        e.stopPropagation();

        if (e.type === 'dragover' || e.type === 'dragenter') {
            e.dataTransfer.dropEffect = 'copy';
            return;
        }

        if (e.type === 'drop') {
            const rawUri =
                e.dataTransfer.getData('text/uri-list') ||
                e.dataTransfer.getData('text/x-moz-url') ||
                e.dataTransfer.getData('text/plain');

            const url = rawUri
                .split("\n")
                .map((line) => line.trim())
                .find((line) => line.length > 0 && !line.startsWith('#'));

            if (!url) {
                return;
            }

            const rect = this.r_container.current.getBoundingClientRect();
            const {x, y} = clientToGraphCoords(this.r_container.current, e.clientX, e.clientY);

            // Now go through the supported URLs
            const match = url.match(/((youtube.com\/watch\?v=)|(youtu.be\/))(\w{11})/)
            if (match) {
                this.props.cb_add_node({ id: "youtube:" + match[4], x: x, y: y });
            }
        }
    }

    render() {
        return (
            <div
                className="my-graph-container"

                onDragOver={this.on_drop_url.bind(this)}
                onDrop={this.on_drop_url.bind(this)}

                style={{flexGrow: 1}}
                ref={this.r_container}
            >
                <D3Graph
                    id="graph-id"
                    data={this.props.data}
                    config={this.state.config}

                    onClickLink={this.on_click_link.bind(this)}
                    onClickGraph={() => this.props.cb_focus_node ? this.props.cb_focus_node(null) : null}

                    onNodePositionChange={this.on_node_position_change.bind(this)}
                />
            </div>
        );
    }
}

export function clientToGraphCoords(
    container: HTMLElement,
    clientX: number,
    clientY: number,
    groupSelector = 'g.graph-container'
): { x: number; y: number } {
    const svg = container.querySelector<SVGSVGElement>('svg')!;
    const graphGroup =
        svg?.querySelector<SVGGElement>(groupSelector) ??
        svg?.querySelector<SVGGElement>('g')!;

    const ctm = graphGroup.getScreenCTM()!;

    const pt = svg.createSVGPoint();
    pt.x = clientX;
    pt.y = clientY;

    const graphPoint = pt.matrixTransform(ctm.inverse());
    return { x: graphPoint.x, y: graphPoint.y };
}